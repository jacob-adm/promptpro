# Command line examples

Small scripts that use your saved prompts from a terminal, an editor or git. Each one is short enough to read before you run it.

## Set up

You need the [PromptPro command](../../docs/manual/command-line.md#set-it-up) as `promptpro`, [jq](https://jqlang.org), and an agent. The examples use Claude Code. To use another agent, set `AGENT` to a command that reads a prompt from standard input, or edit [agent](agent).

```sh
./install        # adds the prompts to your library, in the category Examples
```

Your text goes to the agent you choose. Check what it may see before you pipe in code or logs from work.

## Scripts

| Script | What it does |
|---|---|
| [bisect](bisect) | Finds the edit that broke a saved prompt, by testing the older versions. `./bisect "label this" tests.tsv` |
| [watch](watch) | Prints a log and explains only the kinds of line an older log does not have. `tail -f app.log \| ./watch yesterday.log` |
| [duel](duel) | One agent plants a bug your tests miss, another writes the test that catches it. `./duel cart.py test_cart.py` |
| [evolve](evolve) | Rewrites a saved prompt until it passes your tests, then tries it on cases it never saw. `./evolve "label this" learn.tsv exam.tsv` |
| [argue](argue) | Two models pick a number and attack each other's answer. `./argue "After how many days should an old feature flag be deleted?"` |
| [stack](stack) | Puts two saved prompts together and gives them to an agent. `./stack "the agent noticed" "fix it" < refund.py` |

`duel` runs code that an agent wrote. Run it in a container, or set `PYTEST` to a command that runs in one.

The test files of `bisect` and `evolve` have one case on each line: the input, a tab and the answer you want. A model can answer differently from run to run, so results vary. `bisect` asks each case three times, so eight versions and six cases take about 90 calls.

## Keys and hooks

| File | What it does |
|---|---|
| [keys.zsh](keys.zsh) | Ctrl+G turns what you typed into a shell command. Ctrl+O explains the last error on the screen and remembers the answer (needs tmux). Source it in `.zshrc`. |
| [pick](pick) | A tmux popup that searches your prompts, asks for the blanks and runs the result (needs fzf). If the prompt uses the clipboard, you press Enter yourself. |
| [prepare-commit-msg](prepare-commit-msg) | Git hook that writes the commit message from the staged change. Copy it to `.git/hooks`. |
| [pre-push](pre-push) | Git hook that reads the branch before a push and stops it unless the answer starts with OK. It can be wrong, so keep your other checks. |
| [vscode/tasks.json](vscode/tasks.json), [vscode/keybindings.json](vscode/keybindings.json) | Select a function in VS Code and press Ctrl+Alt+T. The new tests open and run. |

Three more need no file:

```sh
# fix a failing test
pytest 2>&1 | promptpro use "fix the failing test" | claude -p --allowedTools Edit

# hand a job from one agent to the next
promptpro use "first shift" < TODO.md | claude -p --allowedTools Read,Write,Edit > note
(echo "Handoff note"; echo; cat note) | promptpro add
(promptpro use "take over"; promptpro use "handoff note") | claude -p --allowedTools Read,Write,Edit
```

```tmux
# tmux.conf: select text in copy mode and press P to save it as a prompt
bind -T copy-mode-vi P send -X copy-pipe-and-cancel "(echo The agent noticed this; echo; cat) | promptpro add"
```

```vim
" vimrc: select code, press H and the answer replaces it
xnoremap H :!promptpro use harden \| claude -p --tools ""<CR>
```

## In Claude Code

With PromptPro [added to Claude Code](../../docs/manual/command-line.md#use-it-from-an-agent), your prompts are commands there. This one makes the agent quiz you on a function before you merge it. Give it the function and the file:

```
/mcp__promptpro__quiz-me-before-i-merge parse_date src/dates.py
```

Type `/promptpro` to pick from the list instead. The agent can judge an answer wrongly, so run the case if you doubt it.

## The prompts

The prompts are in [prompts](prompts), one file each. Change them to fit your work.

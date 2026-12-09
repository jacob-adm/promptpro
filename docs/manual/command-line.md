# Command line

`promptpro-cli` lists, shows and fills the prompts in your library from a terminal, a script or an AI agent, and checks text for secrets with the same rules as the [Text inspector](text-inspector.md). It reads the library and never writes to it. The same commands are offered to agents as MCP tools.

The screenshots on this page are of the program running in Terminal on macOS, against a made-up library (the one its tests use).

## Set it up

The program comes with the app.

- **macOS:** it is inside the app, at `/Applications/PromptPro.app/Contents/MacOS/promptpro-cli`. To type `promptpro` instead, link it into a folder on your `PATH`:

  ```sh
  mkdir -p ~/.local/bin
  ln -sf /Applications/PromptPro.app/Contents/MacOS/promptpro-cli ~/.local/bin/promptpro
  ```

  If `~/.local/bin` is not on your `PATH`, add `export PATH="$HOME/.local/bin:$PATH"` to `~/.zshrc`.

  Open the app once first, through **Open Anyway** (see [Install](install.md)). Until then, macOS holds the program when it is started from a terminal, and the command waits without printing anything.
- **Linux:** the package installs it as `/usr/bin/promptpro-cli`. Link it the same way to type `promptpro`.

The examples below use `promptpro`. It reads the library where the app keeps it (see [Install](install.md)), whether the app is running or not (W-125). To read another library, set `PROMPTPRO_DB_PATH` to its file.

## List your prompts

`promptpro list` shows each prompt's id, category and first line, favourites first. The brackets hold what you give when you use the prompt: its blanks, and `clipboard` when it uses the clipboard (W-125).

![promptpro list in Terminal](images/cli-list.png)

- `--category NAME` shows one category, `--search TEXT` the prompts whose text contains `TEXT`, and `--favorites` only favourites.
- To name a prompt in the other commands, use its id, the start of its id (4 characters or more), or words from its first line. If the words fit more than one prompt, the command lists them and stops.

## Show a prompt

`promptpro show <prompt>` prints the whole prompt and each blank, with its default value and the values it allows.

![promptpro show in Terminal](images/cli-show.png)

## Fill a prompt

`promptpro use <prompt>` fills the blanks and prints the finished text, and nothing else, so it can be piped into another program (W-126).

- Give each blank with `--set NAME=VALUE`. A blank with a default keeps it unless you give a value. A blank with a list of choices takes only one of them.
- If a value is missing, misspelt or not one of the choices, the command prints what is wrong, prints no text and exits with status 2.
- If the prompt uses the clipboard or the selection, pipe the text in, or add `--clipboard` to use what is on the clipboard. Give one of them, not both. Without either, or when the text is empty, the command stops and says so. A clipboard that looks like a secret is replaced with `[PROTECTED_SECRET]`, as in the app.
- Prompts included in the prompt are filled in, and so are the date, time and other values the app fills in.

![promptpro use in Terminal, with values and with piped text](images/cli-use.png)

What differs from inserting the prompt in the app:

- **No file is read or written.** `{{file:path}}` shows as `[file: path]`, and a note on the error output names each file that was not read or written.
- **No keys are pressed.** `[TAB]` and `[ENTER]` become a tab and a new line, and `[AUTOSUBMIT]` does nothing.
- **Last used is not updated**, because the library is never written.

If the finished text looks like it holds a secret, a warning on the error output names the kind of secret. The text is still printed.

## Check text for secrets

`promptpro inspect` reads text from a file or from what is piped in, and checks it with the app's secret rules. It names every secret it finds, each with its kind and the line it is on, and never prints the secret itself. Text that matches more than one rule, such as `token: ghp_…`, is named once, under the most specific kind. It exits with status 1 when it finds one, so a script can stop before the text is pasted or sent (W-127).

![promptpro inspect in Terminal, on a clean note and on one holding a key](images/cli-inspect.png)

## Use it from an agent

`promptpro-cli mcp` runs an MCP server on standard input and output, with four tools: `list_prompts`, `show_prompt`, `use_prompt` and `inspect_text` (W-128). For Claude Code on macOS:

```sh
claude mcp add -s user promptpro -- /Applications/PromptPro.app/Contents/MacOS/promptpro-cli mcp
```

`-s user` adds the tools in every project. Without it, Claude Code adds them only in the folder you run the command from. If PromptPro is not in Applications, use the path of `promptpro-cli` inside your copy. Restart Claude Code to load the tools; `claude mcp list` shows whether it connects.

Any MCP client that starts a server as a command can use the same command and the argument `mcp`.

Here Claude Code, connected to the made-up library, finds a prompt and fills its blanks:

![Claude Code filling a PromptPro prompt through promptpro-cli mcp](images/cli-mcp.png)

An agent connected this way can read every prompt in your library. It cannot change the library, read or write files through a prompt, or read your clipboard: a prompt that uses the clipboard needs the agent to pass the text itself.

## JSON and exit status

Add `--json` to `list`, `show`, `use` or `inspect` for one JSON object on standard output instead of text.

Add `--help` to any command, such as `promptpro use --help`, to see that command's options.

| Status | Meaning |
| --- | --- |
| 0 | Done. |
| 1 | `inspect` found something that looks like a secret. |
| 2 | An error: an unknown command or option, no matching prompt, a missing or wrong value, no library, or input over the size limit. The message is on the error output. |

## Limits and security

- The library is opened read-only: SQLite refuses every write, and no file is added next to it. While the app is writing, a read waits up to five seconds.
- The program opens no network connection.
- Text piped in, a file given to `inspect` and each MCP message may be up to 1 MiB. A value given with `--set` may be up to 64 KiB.
- The library is not encrypted (see [Install](install.md)), so anyone who can run programs as you can read your prompts with or without this program.

---

[← Browser extension](browser-extension.md) · [Manual home](README.md) · [Hidden characters →](hidden-characters.md)

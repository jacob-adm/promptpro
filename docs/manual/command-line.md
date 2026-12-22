# Command line

`promptpro-cli` lists, shows and fills the prompts in your library from a terminal, a script or an AI agent, and checks text for secrets with the same rules as the [Text inspector](text-inspector.md). It can also add, edit, favourite and delete prompts, and the app can undo each edit and delete. Agents get the commands that read, as MCP tools; [adding and editing](#let-an-agent-add-and-edit-prompts) is off until you switch it on.

The screenshots on this page are of the program running in Terminal on macOS, against a made-up library (the one its tests use).

## Set it up

The program comes with the app.

- **macOS:** it is inside the app, at `/Applications/PromptPro.app/Contents/MacOS/promptpro-cli`. To type `promptpro` instead, link it into a folder on your `PATH`:

  ```sh
  mkdir -p ~/.local/bin
  ln -sf /Applications/PromptPro.app/Contents/MacOS/promptpro-cli ~/.local/bin/promptpro
  ```

  If `~/.local/bin` is not on your `PATH`, add `export PATH="$HOME/.local/bin:$PATH"` to `~/.zshrc`.

  Open the app once first (see [Install](install.md)), so that macOS has checked the download before the program is started from a terminal.
- **Linux:** the package installs it as `/usr/bin/promptpro-cli`. Link it the same way to type `promptpro`.

The examples below use `promptpro`. It reads the library where the app keeps it (see [Install](install.md)), whether the app is running or not (W-125). To read another library, set `PROMPTPRO_DB_PATH` to its file.

## List your prompts

`promptpro list` shows each prompt's id, category and first line, favourites first. The brackets hold what you give when you use the prompt: its blanks, and `clipboard` when it uses the clipboard (W-125).

![promptpro list in Terminal](images/cli-list.png)

- `--category NAME` shows one category, `--search TEXT` the prompts whose text contains `TEXT`, and `--favorites` only favourites.
- To name a prompt in the other commands, use its id, the start of its id (4 characters or more), or words from its first line. A prompt whose first line starts with the words comes before one that only contains them. If the words still fit more than one prompt, the command lists them and stops.

## Show a prompt

`promptpro show <prompt>` prints the whole prompt and each blank, with its default value and the values it allows.

![promptpro show in Terminal](images/cli-show.png)

## Fill a prompt

`promptpro use <prompt>` fills the blanks and prints the finished text, and nothing else, so it can be piped into another program (W-126).

- Give each blank with `--set NAME=VALUE`. A blank with a default keeps it unless you give a value; an empty value (`--set words=`) is used as given, with a note on the error output. Each blank is given once: the same name twice is an error. A blank with a list of choices takes only one of them; capitals do not matter, and the choice is filled in as the prompt writes it.
- If a value is missing, misspelt or not one of the choices, the command prints what is wrong, prints no text and exits with status 2.
- If `[DATE]` or `[DATETIME]` in the prompt has a format that does not exist, such as `[DATE FORMAT="%Q"]`, the command names it and exits with status 2. In the app, it stays in the text as written.
- If the prompt uses the clipboard or the selection, pipe the text in, or add `--clipboard` to use what is on the clipboard. Give one of them, not both. One line break at the end of piped text is dropped, so `echo text |` fits into a sentence. Without either, or when the text is empty, the command stops and says so. A clipboard that looks like a secret is replaced with `[PROTECTED_SECRET]`, as in the app.
- Prompts included in the prompt are filled in, and so are the date, time and other values the app fills in.

![promptpro use in Terminal, with values and with piped text](images/cli-use.png)

What differs from inserting the prompt in the app:

- **No file is read or written.** `{{file:path}}` shows as `[file: path]`, and a note on the error output names each file that was not read or written.
- **No keys are pressed.** `[TAB]` and `[ENTER]` become a tab and a new line, and `[AUTOSUBMIT]` does nothing.
- **Last used is not updated**, because `use` never writes to the library.

If the finished text looks like it holds a secret, a warning on the error output names the kind of secret. The text is still printed.

## Add, edit and delete prompts

These commands change the library, whether the app is running or not. The app shows the change when you switch to its window (W-133).

```sh
promptpro add review.md --category Coding        # from a file; prints the new prompt's id
pbpaste | promptpro add                          # from a pipe
promptpro edit "review this" review.md           # replace the text
promptpro edit "review this" --category Writing  # change only the category
promptpro favorite "review this"                 # --off unmarks it
promptpro delete "review this"
```

- **Name the prompt** as in the other commands. If the words fit more than one prompt, nothing is changed.
- **The text** comes from a file, or from what is piped in. One line break at its end is dropped. Empty text, and text that is not UTF-8, is refused and changes nothing.
- **`add`** puts a prompt in the category `General` unless you give `--category`, and in **Default Context**. `--favorite` marks it as a favourite.
- **`edit` with `--category` and no file** keeps the text. To change both from a pipe, write `-` for the file: `promptpro edit "review this" - --category Writing`.
- **Undo:** the text an edit replaces is in the prompt's [history](prompts.md#version-history), and a deleted prompt can be [restored](prompts.md#restore-a-deleted-prompt) for 30 days.
- **Permission:** a prompt that reads or writes files, or presses Enter by itself, still asks in the app before it does so. The command says so when you save one.
- Text that looks like it holds a secret is saved, with a warning on the error output, because the library is not encrypted.

## Check text for secrets

`promptpro inspect` reads text from a file or from what is piped in, and checks it with the app's secret rules. It names every secret it finds, each with its kind and the line it is on, and never prints the secret itself. Text that matches more than one rule, such as `token: ghp_…`, is named once, under the most specific kind. It exits with status 1 when it finds one, so a script can stop before the text is pasted or sent (W-127).

![promptpro inspect in Terminal, on a clean note and on one holding a key](images/cli-inspect.png)

## Use it from an agent

`promptpro-cli mcp` runs an MCP server on standard input and output, with four tools: `list_prompts`, `show_prompt`, `use_prompt` and `inspect_text` (W-128). For Claude Code on macOS:

```sh
claude mcp add -s user promptpro -- /Applications/PromptPro.app/Contents/MacOS/promptpro-cli mcp
```

`-s user` adds the tools in every project. Without it, Claude Code adds them only in the folder you run the command from. If PromptPro is not in Applications, use the path of `promptpro-cli` inside your copy. Restart Claude Code to load the tools; `claude mcp list` shows whether it connects. After you add or change prompts, type `/mcp`, choose **promptpro** and **Reconnect** to load them without a restart.

Any MCP client that starts a server as a command can use the same command and the argument `mcp`.

The server also offers every prompt in your library as an MCP prompt, so you can pick one yourself instead of asking the agent to call a tool. This works with any model, including one that is poor at calling tools. In Claude Code, type `/promptpro` to see them. The list shows each prompt as `/promptpro:` followed by a name made from its first line, with its category and its blanks:

![Claude Code listing the prompts of the made-up library as commands](images/cli-mcp-prompts.png)

Pick one with the arrow keys and press Tab: Claude Code puts the command that runs into the box, such as `/mcp__promptpro__review-this-pull-request`, with a hint for each blank. Type that form if you type the command yourself; the `/promptpro:` form in the list is not accepted when typed and gives `Unknown command`. The blanks follow the name, separated by spaces, in the order they appear in the prompt, for example `/mcp__promptpro__review-this-pull-request security 150`. Only values at the end can be left out, and a blank left out keeps its default. A prompt that uses the clipboard takes the text as its last value, named `clipboard`. For values that contain spaces, ask the agent to use the `use_prompt` tool instead. Two prompts whose first lines give the same name get the start of their id added. Other clients show MCP prompts in their own way, and some do not show them at all.

Here Claude Code, connected to the made-up library, finds a prompt and fills its blanks:

![Claude Code filling a PromptPro prompt through promptpro-cli mcp](images/cli-mcp.png)

An agent connected this way can read every prompt in your library. It cannot change the library unless you [let it](#let-an-agent-add-and-edit-prompts), read or write files through a prompt, or read your clipboard: a prompt that uses the clipboard needs the agent to pass the text itself.

## Let an agent add and edit prompts

Start the server with `--allow-write` and it offers two more tools, `add_prompt` and `edit_prompt` (W-134). In Claude Code, replace the connection you have:

```sh
claude mcp remove -s user promptpro
claude mcp add -s user promptpro -- /Applications/PromptPro.app/Contents/MacOS/promptpro-cli mcp --allow-write
```

In a settings file, use `"args": ["mcp", "--allow-write"]`. To switch it off, connect again without it.

- **No tool deletes a prompt**, and none changes favourites.
- **Your text is kept.** Before the server replaces a text it did not write itself, it saves that text in the prompt's [history](prompts.md#version-history) as "Before an agent changed it". The app does not clear these versions away, however often the agent edits.
- **Files and Enter still ask.** If an agent writes a prompt that reads or writes files, or presses Enter by itself, the app asks you before it does so.
- An agent can be misled by a web page or file it reads. Switch this on for agents you would trust to edit your prompts, and look through a changed prompt before you use it.

An agent that can run commands on your computer can run `promptpro add`, `edit` and `delete` with or without this option.

## Other apps and models

Apps that start an MCP server as a command take the same server: the program's path as the command, and `mcp` as its only argument. Most of them use this shape in a settings file:

```json
{
  "mcpServers": {
    "promptpro": {
      "command": "/Applications/PromptPro.app/Contents/MacOS/promptpro-cli",
      "args": ["mcp"]
    }
  }
}
```

| App | Where it goes | Your prompts as commands |
| --- | --- | --- |
| Claude Code | `claude mcp add` (above) | Yes, listed as `/promptpro:…`, run as `/mcp__promptpro__…` |
| Gemini CLI | `~/.gemini/settings.json`, or `gemini mcp add` | Yes, as slash commands |
| Claude Desktop | **Settings › Developer › Edit Config**, which opens `~/Library/Application Support/Claude/claude_desktop_config.json` | Not stated in its guide |
| VS Code (Copilot) | `~/.copilot/mcp-config.json`, with `"type": "stdio"` added next to `"command"` | No: Copilot sessions offer the tools only |

A tool call with a missing, unknown or wrongly typed argument is refused with a message that names it.

These are taken from each app's own setup guide in December 2026; check it if a step has moved. Restart the app after changing its settings.

The tools work only as well as the model calls them. Small or local models often call tools badly or not at all. With those, use your prompts as commands in an app that offers them, or fill the prompt yourself and hand the finished text to the model. With [Ollama](https://ollama.com), for example:

```sh
promptpro use "review" --set focus=security | ollama run gpt-oss:20b
```

The model sees only the filled prompt, so this works with any model that reads text from its input, and needs no MCP at all.

## JSON and exit status

Add `--json` to any command except `mcp` for one JSON object on standard output instead of text.

Add `--help` to any command, such as `promptpro use --help`, to see that command's options.

| Status | Meaning |
| --- | --- |
| 0 | Done. |
| 1 | `inspect` found something that looks like a secret. |
| 2 | An error: an unknown command or option, no matching prompt, a missing or wrong value, no library, or input over the size limit. The message is on the error output. |

## Limits and security

- `list`, `show`, `use`, `inspect` and `mcp` open the library read-only: SQLite refuses every write, and no file is added next to it. Only `add`, `edit`, `favorite`, `delete` and `mcp --allow-write` can change it, and none of them creates a library. While another program is writing, a command waits up to five seconds.
- The program opens no network connection.
- Text piped in, a file given to `add`, `edit` or `inspect`, and each MCP message may be up to 1 MiB. A value given with `--set` may be up to 64 KiB.
- The library is not encrypted (see [Install](install.md)), so anyone who can run programs as you can read your prompts with or without this program.

---

[← Browser extension](browser-extension.md) · [Manual home](README.md) · [Hidden characters →](hidden-characters.md)

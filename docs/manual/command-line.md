# Command line

`promptpro-cli` lists, shows and fills the prompts in your library from a terminal, a script or an AI agent, and checks text for secrets with the same rules as the [Text inspector](text-inspector.md). It can also add, edit, favourite and delete prompts, undo that, pin clips, work with the Inbox, and back up, export and import the library. Agents get the commands that read, as MCP tools; [adding and editing](#let-an-agent-add-and-edit-prompts) is off until you switch it on.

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

## Finish names with Tab

Completion fills in commands, options, categories, your prompts, their blanks and the choices a blank allows (W-137). Switch it on once:

| Shell | Add this |
| --- | --- |
| zsh (macOS) | `source <(promptpro completion zsh)` in `~/.zshrc`, after the line that runs `compinit`. If there is none, add `autoload -Uz compinit && compinit` before it. |
| bash | `eval "$(promptpro completion bash)"` in `~/.bashrc` |
| fish | `promptpro completion fish \| source` in `~/.config/fish/config.fish` |

Then, in a new terminal, `promptpro use rev` and Tab finds "Review this pull request", and Tab after `--set focus=` shows the choices.

- Any part of a prompt's first line finds it. bash does this only when one prompt fits; with more, type how the line begins.
- A prompt is offered by its id when its first line is shared with another prompt, is longer than 100 characters, or holds characters that a terminal would not show as they are.
- It works for `promptpro` and `promptpro-cli`. It reads your library when you press Tab, changes nothing and runs nothing you have typed.

## List your prompts

`promptpro list` shows each prompt's id, category and first line, favourites first. The brackets hold what you give when you use the prompt: its blanks, and `clipboard` when it uses the clipboard (W-125).

![promptpro list in Terminal](images/cli-list.png)

- `--category NAME` shows one category, `--context NAME` one context, `--library NAME` the prompts in one library, `--search TEXT` the prompts whose text contains `TEXT`, and `--favorites` only favourites. Capital letters make no difference in a name. Given together, a prompt must fit all of them.
- `--sort` puts the list in another order, without favourites first: `updated`, `created` and `used` start with the most recent, `name` goes by the first line, and `category` by category and then first line.
- `--limit N` shows the first N, and the last line says how many there are: `promptpro list --sort used --limit 10` shows the ten you used last.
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
- Each `[POPCLIP]` or `{{popclip}}` in the prompt takes one clip, and `{{clip:2}}` or `[CLIPBOARD(2)]` uses the second clip you give. Give each clip with `--clip FILE`, in order, for example `promptpro use compare --clip old.txt --clip new.txt`; `--clip -` reads one from standard input. With too few or too many clips the command says so and exits with status 2 (W-144). Without `--clip`, piped text or `--clipboard` counts as one clip. The app's own [clip queue](clip-queue.md) is not used.
- Prompts included in the prompt are filled in, and so are the date, time and other values the app fills in.

![promptpro use in Terminal, with values and with piped text](images/cli-use.png)

What differs from inserting the prompt in the app:

- **No file is read or written.** `{{file:path}}` shows as `[file: path]`, and a note on the error output names each file that was not read or written.
- **No keys are pressed.** `[TAB]` and `[ENTER]` become a tab and a new line, and `[AUTOSUBMIT]` does nothing.
- **Last used is not updated**, because `use` never writes to the library.

If the finished text looks like it holds a secret, a warning on the error output names the kind of secret. The text is still printed.

## Add, edit and delete prompts

These commands change the library, whether the app is running or not. An open app shows the change within a second or two, without a click, and can undo it (W-133, W-157). A prompt open in the editor changes with it, except where you have edits that are not saved: those are kept, and saving them keeps the other text in the prompt's History.

```sh
promptpro add review.md --category Coding        # from a file; prints the new prompt's id
pbpaste | promptpro add                          # from a pipe
promptpro edit "review this" review.md           # replace the text
promptpro edit "review this" --category Writing  # change only the category
promptpro edit "review this" more.md --append   # add to the end of the text
promptpro favorite "review this"                 # --off unmarks it
promptpro delete "review this"
```

- **Name the prompt** as in the other commands. If the words fit more than one prompt, nothing is changed.
- **The text** comes from a file, or from what is piped in. One line break at its end is dropped. Empty text, and text that is not UTF-8, is refused and changes nothing.
- **`add`** puts a prompt in the category `General` unless you give `--category`, and in **Default Context** unless you give `--context`. `--favorite` marks it as a favourite.
- **`edit` with `--category` or `--context` and no file** keeps the text. `--context NAME` moves the prompt to that context. To change the text too from a pipe, write `-` for the file: `promptpro edit "review this" - --category Writing`.
- **`edit --append`** puts the text on a new line at the end and keeps what is there. A prompt can grow to 1 MiB this way.
- **`edit --if-category NAME`** changes the prompt only while it is in that category. Otherwise nothing changes, the command says where the prompt is, and it exits with status 3. Capital letters make no difference.
- **Undo:** see [Look back and undo](#look-back-and-undo).
- **Permission:** a prompt that reads or writes files, presses Enter by itself or types its text (`[MIMIC]`) still asks in the app before it does so. The command says so when you save one.
- Text that looks like it holds a secret is saved, with a warning on the error output, because the library is not encrypted.

### Several agents or scripts at once

Commands that run at the same moment do not undo each other: if one changes the text and another the category, both changes are saved (W-158). Two rules keep it that way for your own scripts:

- **Add with `--append`.** A script that reads a prompt, adds a line and saves the whole text again loses what another one added in between.
- **Take a prompt with `--if-category`.** If each agent looks for prompts in `To fix`, this command gives the prompt to one of them. The others get status 3 and look for the next one:

```sh
promptpro edit 3f2a9c1e --if-category "To fix" --category Fixing && echo "It is mine"
```

Two commands that each replace the whole text still leave the text of the later one. The other text is in the prompt's history.

### Wait for the next prompt

Agents can hand work to each other by moving a prompt from one category to the next. `promptpro wait` is for the one whose turn comes next: it waits until a prompt is there, prints it as `show` does, and ends (W-160). It notices a prompt within about a second, whether you moved it in the app or an agent did from a terminal.

```sh
promptpro wait --category "To fix"                              # wait, then print the prompt
promptpro wait --category "To fix" --take Fixing --timeout 600  # take it, or give up after 10 minutes
```

- **A prompt that is already there** is printed at once. Of several, the one that was not changed for longest comes first.
- **`--take CATEGORY`** moves the prompt to that category before printing it. When several agents wait, only one of them gets it, and the others go on waiting. Without `--take` nothing is changed, so the next `wait` prints the same prompt until someone moves it.
- **`--timeout SECONDS`** ends the wait with status 4 when no prompt came. Without it, the command waits until you stop it with Ctrl+C. In a script or an agent's command, give one: a wait that is left behind would still take a prompt.
- **`--context NAME`** waits for a prompt in one context, with or without a category.
- Add `--json` to get the prompt as one JSON object.

## Organize with categories, contexts and libraries

These commands do what the app does on its **Prompts** and **Libraries** pages, and an open app shows the change within a second or two (W-159). See [contexts](prompts.md#contexts) and [libraries](libraries-and-ab-testing.md#libraries) for what each is for.

```sh
promptpro category                              # every category, and how many prompts it holds
promptpro category rename Coding Development    # Coding/Rust becomes Development/Rust
promptpro context create "Client work"
promptpro edit "review this" --context "Client work"
promptpro context rename "Client work" Customers
promptpro context delete Customers --yes        # its prompts move to Default Context
promptpro library create "Review kit" --description "For code review"
promptpro library add "Review kit" "review this"
promptpro library remove "Review kit" "review this"   # the prompt itself is kept
```

`promptpro context` and `promptpro library` without anything else list what you have, as `promptpro category` does. Put names with spaces in quotes.

- **There is no undo for these**, so two of them ask first. Deleting a context that holds prompts needs `--yes`. Renaming a category to one that already holds prompts puts the two together, which needs `--merge`. Without the option nothing changes, and the command says why.
- **Names are used once.** Two contexts cannot share a name, and `library create` refuses a name that is in use, whatever the capitals. **Default Context** cannot be renamed or deleted.
- **Pinned** holds your pinned clips, so `category rename` refuses it, both as the old name and as the new one.
- A library cannot be renamed or deleted, neither here nor in the app.

## Look back and undo

```sh
promptpro history "review this"            # the versions kept, newest first
promptpro history "review this" --diff 3   # version 3 against the text as it is now
promptpro history "review this" --show 3   # print version 3 and nothing else
promptpro restore "review this" 3          # bring version 3 back
promptpro history --deleted                # deleted prompts that can be restored
promptpro restore --deleted "review this"  # bring one back with its history
```

- These are the versions the app shows under [History](prompts.md#version-history), and the prompts under [Recently deleted](prompts.md#restore-a-deleted-prompt) (W-135).
- **A restore can be undone too:** the text it replaces is kept as a version.
- In a comparison, `-` marks a line only the old version has and `+` a line only the present text has.
- **Keep a version yourself** with `checkpoint`, for example before a rewrite. Like **Checkpoint Version** in the app, it is never dropped, and `--note` says what it was for (W-161):

```sh
promptpro checkpoint "review this" --note "before the rewrite"
```

- Versions keep their numbers. When the oldest automatic ones are dropped, the numbers start higher than 1.

## Pinned clips and the Inbox

```sh
promptpro pin                          # the pinned clips, numbered as in [PINNEDITEM=0]
echo "Kind regards, Sam" | promptpro pin add
promptpro pin remove 0                 # unpin the newest one, for good
promptpro inbox --limit 10             # the ten things copied last
promptpro inbox save "meeting notes" --category Work
promptpro inbox delete "meeting notes" # to the Inbox trash; restore brings it back
```

- These are the clips under **Pinned** on the [Clip queue](clip-queue.md) page. An open app shows a change at once (W-161).
- An item in the [Inbox](capture.md) is named by the start of its id or by words from its first line. `inbox show` prints it, and `inbox save` makes a prompt of it and prints the prompt's id. Pictures are listed, but cannot be saved as prompts.
- If the app's Inbox page is open, it shows an item you delete or restore here after you open the page again.
- **Emptying the trash and choosing what is captured** are done in the app only.
- **No [agent tool](#use-it-from-an-agent) reads the Inbox**, because it holds whatever you copied. An agent that can run commands on your computer can run `promptpro inbox`, as it can any other program.

## Move or back up your library

`promptpro backup` copies the library, with history, libraries, the text in the Inbox and settings, to the `backups` folder the app uses, and prints the file's path. Pictures in the Inbox are not part of a backup. A library chosen with `PROMPTPRO_DB_PATH` gets a folder of its own next to it, such as `team.db-backups` for `team.db`. `promptpro backup --list` lists the backups. As in the app, the newest 14 made by hand are kept, and the app's daily backups are not touched. To go back to one, see [Restore a backup](settings.md#restore-a-backup).

An export file holds the prompts and contexts only, and can be read into another library:

```sh
promptpro export prompts.json            # every prompt and context, in the app's export file
promptpro export | gzip > prompts.gz     # or to a pipe
promptpro import prompts.json --dry-run  # say what would change, and change nothing
promptpro import prompts.json
```

- It is the same [export file](export-and-import.md) the app writes and reads, with the same rules: import never deletes, and replaces a prompt only with a more recent edit (W-136).
- **Import does all of a file or none of it.** If any part fails, the library stays as it was. The text an import replaces is kept in the prompt's history.
- **`export` does not replace a file** unless you add `--force`. The file it writes can be read by your user account only (macOS and Linux). It is not encrypted.
- Open PromptPro once on a new computer before importing there, so that there is a library to import into.

## Compare two prompts on a model

`promptpro compare` gives two prompts the same inputs on the model you choose. You read both answers and pick the better one without being told which prompt wrote it. Then it says which prompt you preferred, and whether that could be chance (W-138).

```sh
promptpro compare "review this" "check this change" --model ollama:llama3.2 \\
  --input one.diff --input two.diff --input three.diff --input four.diff --input five.diff --input six.diff
pbpaste | promptpro compare "review this" "check this change" --model ollama:llama3.2 --inputs -   # one input on each line
promptpro compare "review this" --version 3 --model ollama:llama3.2 --input one.diff   # against an earlier version
```

| `--model` | What answers |
| --- | --- |
| `ollama:NAME` | [Ollama](https://ollama.com), at the address in `OLLAMA_HOST` if you set one |
| `lmstudio:NAME` | [LM Studio](https://lmstudio.ai), with its local server started |
| `llamacpp:NAME` | llama.cpp's `llama-server` |
| `jan:NAME` | [Jan](https://jan.ai), with its local API server started |
| `vllm:NAME` | [vLLM](https://docs.vllm.ai) |
| `api:NAME --url URL` | Any other server with the OpenAI-style chat API, for example `--url http://127.0.0.1:5001/v1`. `--url` also gives another address for the four above. |
| `"program:COMMAND"` | Any program that reads a prompt on standard input and prints an answer, for example `"program:llm -m NAME"` |

### Paid services

With your own key, `--model` also takes `claude:NAME`, `openai:NAME`, `gemini:NAME`, `mistral:NAME`, `xai:NAME`, `groq:NAME`, `deepseek:NAME`, `openrouter:NAME`, `together:NAME`, `fireworks:NAME`, `cerebras:NAME`, `perplexity:NAME`, `cohere:NAME` and `huggingface:NAME`. `NAME` is the model's name as the service writes it.

```sh
promptpro key set openai      # asks for the key without showing it
promptpro compare "review this" "check this change" --model openai:NAME --input one.diff --input two.diff
```

- **It asks first.** `compare` says which service gets the text and how many requests it makes, and sends nothing until you answer `y`. `--yes` answers for you. The service may charge you for each request, and its own terms say what it does with the text.
- **Your key** is kept in the system keychain: Keychain on macOS, Credential Manager on Windows, and the Secret Service (such as GNOME Keyring) on Linux. PromptPro never prints it and does not take it as an argument. If none is saved, the service's usual environment variable is used, such as `OPENAI_API_KEY`.
- **A key goes to one place.** A service's key is sent only to that service. For a server of your own that needs a key, save it under the server's address, as in `promptpro key set https://models.example.com`. It is never sent to another computer without encryption.
- `promptpro key list` shows which services have a key and where it comes from. `promptpro key remove NAME` deletes one.
- A service that is busy is asked again up to two times. Anything else stops the comparison, and the requests made until then may still be charged.

### How it works

- **Each `--input` file** is one input, used as the prompt's clipboard text. Prompts that do not use the clipboard need none. `--set NAME=VALUE` fills a blank in whichever prompt has it.
- **`--inputs FILE`** takes many inputs from one file: one on each line, such as a column copied from a spreadsheet, or longer ones with a line of `---` between them. `--inputs -` reads them from a pipe, and you still pick in the terminal.
- **Picking:** answer `1`, `2`, `=` for no difference, or `q` to stop. Which answer comes first changes at random. An answer can still give its prompt away, for example by its length.
- **The result** says one prompt is better only when a split that uneven would come up less than 5% of the time if neither were better. That takes at least six inputs, all won by the same prompt. With fewer it says so, and the pick is only an impression. It speaks for your inputs, your judgement and that model.
- **Decide on the inputs before you start.** Adding inputs until one prompt wins makes a chance result more likely. If you stop early, there is no result.
- **What is sent:** the filled-in prompts, to the model you name. If any of them looks like it holds a secret, nothing is sent and no program is started.
- **Another computer** gets the text only with `--allow-remote`, and unencrypted unless the address starts with `https`. That goes for `OLLAMA_HOST`, `--url`, and Ollama's cloud models, which do not run on your computer. An app can still pass text on by itself: LM Studio does when you link it to another device, and a program can do what it likes with what it gets.
- **The right model:** if a server lists its models and the one you name is not there, nothing is sent and the list is shown. Some apps would otherwise answer with whichever model is loaded.
- **Whole answers only:** a refusal, an empty answer, an error or an answer cut off at a length limit stops the comparison and says so.
- **Programs** are started directly, without a shell, once for each answer. The command is split at spaces; for anything that needs quotes or pipes, put it in a script and name the script. Only the program's name is kept with a saved comparison, not its options.
- `--json` prints every answer with the prompt it came from, and does not ask. Without `--save` nothing is kept: neither the answers nor your picks.
- **`--save`** keeps the answers in the library instead of asking, so you can [pick in the app](libraries-and-ab-testing.md#comparisons).

## Check text for secrets

`promptpro inspect` reads text from a file or from what is piped in, and checks it with the app's secret rules. It names every secret it finds, each with its kind and the line it is on, and never prints the secret itself. Text that matches more than one rule, such as `token: ghp_…`, is named once, under the most specific kind. It exits with status 1 when it finds one, so a script can stop before the text is pasted or sent (W-127).

![promptpro inspect in Terminal, on a clean note and on one holding a key](images/cli-inspect.png)

## Use it from an agent

`promptpro-cli mcp` runs an MCP server on standard input and output, with six tools: `list_prompts`, `show_prompt`, `use_prompt`, `inspect_text`, `prompt_history` and `wait_for_prompt` (W-128). For Claude Code on macOS:

```sh
claude mcp add -s user promptpro -- /Applications/PromptPro.app/Contents/MacOS/promptpro-cli mcp
```

`-s user` adds the tools in every project. Without it, Claude Code adds them only in the folder you run the command from. If PromptPro is not in Applications, use the path of `promptpro-cli` inside your copy. Restart Claude Code to load the tools; `claude mcp list` shows whether it connects. After you add or change prompts, type `/mcp`, choose **promptpro** and **Reconnect** to load them without a restart.

Any MCP client that starts a server as a command can use the same command and the argument `mcp`.

For a prompt with `[POPCLIP]`, `use_prompt` takes the clips as a list in its `clips` argument.

The server also offers every prompt in your library as an MCP prompt, so you can pick one yourself instead of asking the agent to call a tool. This works with any model, including one that is poor at calling tools. In Claude Code, type `/promptpro` to see them. The list shows each prompt as `/promptpro:` followed by a name made from its first line, with its category and its blanks:

![Claude Code listing the prompts of the made-up library as commands](images/cli-mcp-prompts.png)

Pick one with the arrow keys and press Tab: Claude Code puts the command that runs into the box, such as `/mcp__promptpro__review-this-pull-request`, with a hint for each blank. Type that form if you type the command yourself; the `/promptpro:` form in the list is not accepted when typed and gives `Unknown command`. The blanks follow the name, separated by spaces, in the order they appear in the prompt, for example `/mcp__promptpro__review-this-pull-request security 150`. Only values at the end can be left out, and a blank left out keeps its default. A prompt that uses the clipboard takes the text as its last value, named `clipboard`. For values that contain spaces, ask the agent to use the `use_prompt` tool instead. Two prompts whose first lines give the same name get the start of their id added. Other clients show MCP prompts in their own way, and some do not show them at all.

Here Claude Code, connected to the made-up library, finds a prompt and fills its blanks:

![Claude Code filling a PromptPro prompt through promptpro-cli mcp](images/cli-mcp.png)

An agent connected this way can read every prompt in your library. It cannot change the library unless you [let it](#let-an-agent-add-and-edit-prompts), read or write files through a prompt, or read your clipboard: a prompt that uses the clipboard needs the agent to pass the text itself.

## Let an agent add and edit prompts

Start the server with `--allow-write` and it offers four more tools: `add_prompt`, `edit_prompt`, `restore_prompt` and `favorite_prompt` (W-134). In Claude Code, replace the connection you have:

```sh
claude mcp remove -s user promptpro
claude mcp add -s user promptpro -- /Applications/PromptPro.app/Contents/MacOS/promptpro-cli mcp --allow-write
```

In a settings file, use `"args": ["mcp", "--allow-write"]`. To switch it off, connect again without it.

- **Several agents can share a library.** `edit_prompt` takes `append`, which adds to the end of the text, and `if_category`, which changes the prompt only while it is in that category (see [Several agents or scripts at once](#several-agents-or-scripts-at-once)).
- **An agent can wait for work.** `wait_for_prompt` does what [`promptpro wait`](#wait-for-the-next-prompt) does, for 25 seconds unless the agent asks for another time, up to 50. Then it answers that none came, and the agent can call it again. Its other calls are answered meanwhile, and a wait that is cancelled or whose agent is gone takes nothing. Taking a prompt, with `take`, needs `--allow-write`.
- **An agent can undo its own edits.** `prompt_history` lists a prompt's earlier versions, and `restore_prompt` brings one back.
- **No tool deletes a prompt**, or brings back one that you deleted.
- **Your text is kept.** Before the server replaces a text it did not write itself, it saves that text in the prompt's [history](prompts.md#version-history) as "Before an agent changed it". Text that is only added to stays in the prompt, so it is saved when an agent later replaces it. The app does not clear these versions away, however often the agent edits.
- **Files and Enter still ask.** If an agent writes a prompt that reads or writes files, presses Enter by itself or types its text, the app asks you before it does so.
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

## Examples to try

[examples/cli](../../examples/cli/README.md) has short scripts that use your prompts with an agent: a git hook that writes the commit message, keys for zsh, tmux, Vim and VS Code, a search for the edit that broke a prompt, and more. They come with their prompts.

## JSON and exit status

Add `--json` to any command except `mcp` for one JSON object on standard output instead of text.

Add `--help` to any command, such as `promptpro use --help`, to see that command's options.

| Status | Meaning |
| --- | --- |
| 0 | Done. |
| 1 | `inspect` found something that looks like a secret. |
| 2 | An error: an unknown command or option, no matching prompt, a missing or wrong value, no library, or input over the size limit. The message is on the error output. |
| 3 | `edit --if-category` found the prompt in another category and changed nothing. |
| 4 | `wait` was given a `--timeout`, and no prompt came in that time. |

## Limits and security

- `list`, `show`, `use`, `inspect`, `wait`, `backup` and `mcp` open the library read-only: SQLite refuses every write, and no file is added next to it except the backups. Only `add`, `edit`, `favorite`, `delete`, `checkpoint`, `restore`, `import`, `compare --save`, `wait --take`, `mcp --allow-write` and the `category`, `context`, `library`, `pin` and `inbox` commands that create, rename, add, save, remove, delete or restore can change it, and none of them creates the library file. While another program is writing, a command waits up to five seconds.
- Only `compare` opens a network connection, and only to this computer unless you name a paid service or add `--allow-remote` (see [Compare two prompts](#compare-two-prompts-on-a-model)).
- Text piped in, a file given to `add`, `edit` or `inspect`, and each MCP message may be up to 1 MiB. A value given with `--set` may be up to 64 KiB.
- A prompt that holds terminal control codes, such as one that clears the screen, renames the window or writes the clipboard, cannot use them on yours: `list`, `show` and every other command that prints a prompt's text, name or id show each such character spelled out, as `\x1b` for example. Line breaks, also Windows ones, and tabs stay as they are. `--json` escapes these characters too. `use` prints the prompt exactly as it is stored, because its output is meant for a pipe or another program.
- The library is not encrypted (see [Install](install.md)), so anyone who can run programs as you can read your prompts with or without this program.

---

[← iPhone](iphone.md) · [Manual home](README.md) · [Hidden characters →](hidden-characters.md)

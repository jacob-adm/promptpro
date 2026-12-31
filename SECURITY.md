# Security

PromptPro keeps prompts, clipboard history and settings in a local SQLite database, and inserts
prompts into other apps and web pages. Its browser extension reaches the desktop app through a
native messaging helper, `promptpro-host`, over standard input and output. A command line program,
`promptpro-cli`, uses the same database from a terminal or, as an MCP server, for an AI agent.

## What PromptPro does to keep your data contained

- **No network use.** The app opens no network ports and holds no connection to another machine;
  the end-to-end tests check this on the running app. There is no auto-updater.
  One command of the command line program, `promptpro-cli compare`, gives the prompts you name to
  the model you name. It refuses text that looks like a secret, and it refuses other computers and
  Ollama's cloud models unless you add `--allow-remote`. It can ask a paid service you name, with your
  key from the system keychain, and only after you agree. It can also start a program you name, and
  what that program does with the text is up to the program.
- **The database is private to your account, and not encrypted.** The file and its folder are
  readable only by your account. Anyone who can read your files as you can read it.
- **Private clipboard content is not captured.** Capture is off until you turn it on. It skips
  anything a password manager marks as private, text that looks like a secret such as an API key,
  and apps you tell it to ignore.
- **Web pages cannot read your library.** The extension's prompt picker runs in an extension
  frame, so a page receives only the text you insert. The picker answers only when you opened it, not
  when a page loads it. A page cannot message the extension, and the helper accepts only the PromptPro
  extension.
- **The command line program writes only when told to.** `promptpro-cli` changes the library only
  when you run `add`, `edit`, `favorite`, `delete`, `checkpoint`, `restore`, `import`, `compare --save`,
  `wait --take`, or a `category`, `context`, `library`, `pin` or `inbox` command that changes something,
  or start its MCP server with `--allow-write`; otherwise it opens the database read-only. It writes two
  kinds of files: the one you name for `export`, and a copy of the library in the backups folder when
  you run `backup`, which then removes the oldest copies made by hand beyond 14. It presses no keys, reads a file only when you name it on
  the command line, and reads the clipboard only when given `--clipboard`.
- **Agents read; writing is off by default.** The MCP server never reads the clipboard. An agent
  connected to it can read every prompt in the library. With `--allow-write` it can also add and edit
  prompts, mark favorites, restore earlier versions and move a prompt it waited for to another
  category, not delete any, and the text it replaces is kept in the prompt's history. An agent that
  can run commands as you can also run the ones that write.
- **Prompts that touch files or send by themselves ask first.** A prompt that reads or writes a
  file, presses Enter after inserting, or types its text key by key (where a line break is a press of Enter),
  runs only after you allow that prompt in the app, and asks again when it, or a prompt it includes,
  changes. An import allows nothing.
- **Hidden characters are shown.** Before text with invisible characters is inserted, PromptPro
  marks each one and lets you strip them.
- **Sign-in and bank sites are left alone.** Save Selection saves nothing from password manager,
  bank and sign-in sites, and you can add your own.
- **The developer tools tab reads pages only for you.** On any site where you open it, it reads the
  page when you use its buttons and, while the developer tools are open, notes the page's requests.
  It sends nothing. Header, form and posted values are left out of the text, and secrets it
  recognizes are removed.

The [security audit](docs/security-audit-2026-11.md) lists what was reviewed, each finding and its
fix, and what was not covered.

## Checking a download

Since 1.1.10, the macOS files are signed with a Developer ID certificate (team `74P86QE43S`) and
notarized by Apple, and macOS checks this when you open the app. The Linux files and the browser
extension zip are not signed. The [release notes](RELEASE_NOTES.md) list the SHA-256 sum of every
file and the commands that check them.

## Reporting a vulnerability

Please report security problems privately, through GitHub's "Report a vulnerability" button on the
repository's Security tab. Please do not open a public issue.

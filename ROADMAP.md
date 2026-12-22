# PromptPro roadmap

This page lists what is planned for PromptPro after version 1.1.12, in the order the work is expected to happen. It has no dates. Items can change, move or be dropped as they are tested, and a feature is available only when the [release notes](RELEASE_NOTES.md) say so.

## What will not change

- Your library stays on your computer, with no account needed.
- The desktop app opens no network connection. Features that need one live outside it and are off until you use them.
- Anything that lets another program change your library is off until you turn it on.
- PromptPro will not add features that break the terms of service of the sites and services it works with.

## Next

### Safer edits and deletes

- Keep the previous text automatically whenever a prompt is overwritten, whether the change comes from the app, the browser extension, a synced file or the command line.
- Restore a deleted prompt together with its history.

### Writing from the command line

- Add, edit, favorite and delete prompts with `promptpro-cli`, with text from a file or a pipe.
- Let AI agents connected over MCP add and edit prompts, only when you start the server with write access. Agents will not be able to delete prompts.
- A prompt written this way still needs your approval in the app before it can read or write files or press Enter.

## Later

### More command line tools

- View and restore earlier versions of a prompt.
- Export and import the library.
- Complete prompt names in the shell.

### Comparing prompts on real models

- Run each variant of an A/B test on the same input and compare the answers side by side.
- Local models through Ollama first, then commercial APIs with your own key.
- Runs start from the command line. Keys are kept in the system keychain, and text that looks like a secret is not sent.

### Browser DevTools panel

- Fill a prompt with a console error, a failed request or a selected element, on any site where you can open DevTools.
- You choose what goes into the prompt. Cookies and sign-in headers are masked by default.
- The panel reads what DevTools shows and does not repeat a site's requests.

## Exploring

### PromptPro on a phone

- Find a prompt, fill in its blanks, and copy or share it into another app.
- The likely route is the existing **Prompts as files** folder, kept in a synced drive that you choose, with no PromptPro server.
- The first platform is not decided. Clipboard capture, hotkeys and the Command Deck would stay on the desktop.

## Suggestions

To suggest a feature, or to say which of these you would use, [open an issue](https://github.com/jacob-adm/promptpro/issues). Please report security problems privately, as described in [SECURITY.md](SECURITY.md).

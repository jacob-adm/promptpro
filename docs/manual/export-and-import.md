# Export and import

Both buttons are in **Settings**, under **Your data**. Click **Export prompts…** and pick a file to save every prompt. Click **Import prompts…** and pick that file to load them back, on this computer or another one (W-11). The [command line](command-line.md#move-or-back-up-your-library) reads and writes the same file. Without the desktop app, the browser extension [exports the prompts kept in the browser](browser-extension.md#without-the-desktop-app) to a file you can import here.

The file holds your prompts and your contexts. For each prompt it keeps the text, category, context, favorite mark, and when the prompt was created, last edited and last used. It does not hold version history, libraries, A/B tests, the Inbox, the clip queue, hotkeys or settings. For a copy of the whole database, use **Back up now** in **Settings** (W-63).

Import never deletes anything:

- A prompt that is not in your library is added.
- A prompt that is already there is replaced only when the file holds the more recent edit. Otherwise it stays as it is.
- A context that is not in your library is added. A prompt whose context is missing from both the file and your library goes to the default context.

When the import is done, PromptPro says what happened, naming only the parts that apply: how many prompts were added, updated or already up to date, and how many contexts were added. It also says how many of the arriving prompts read or write files or send by themselves, since PromptPro asks before their first use. If any contain hidden characters, it says how many and names up to three of them.

Import takes the whole file or, if any part of it fails, nothing. It refuses a file that is not a PromptPro export, and a file made by a newer PromptPro than yours.

## The export file

The export is a JSON file you can read or process with other tools:

```json
{
  "format": "promptpro-export",
  "version": 1,
  "exported_at": "2026-11-28T15:04:05Z",
  "contexts": [
    { "id": "default", "name": "Default Context", "user_id": "local" }
  ],
  "prompts": [
    {
      "id": "…",
      "user_id": "local",
      "text": "Summarise the text below in five bullet points:\n\n{{clipboard}}",
      "category": "Writing",
      "context_id": "default",
      "created_at": "2026-11-20T09:00:00Z",
      "updated_at": "2026-11-27T16:30:00Z",
      "is_favorite": false,
      "last_used": null
    }
  ]
}
```

Times are in UTC. `last_used` is `null` for a prompt that has never been used. To import a file you edited, keep `format` and `version` as they are, and give each new prompt its own `id`.

---

[← Prompts](prompts.md) · [Manual home](README.md) · [Capture and the Inbox →](capture.md)

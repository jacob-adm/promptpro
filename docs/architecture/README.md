# PromptPro architecture

This folder describes how PromptPro is built and what evidence shows each part works. Every table here is either checked by a test or says plainly that it is not.

Start with **[PromptPro, screen by screen](exhibit.md)**: one page that ties the pages below together, surface by surface. Its figures and images are checked by `tests/unit/architectureMap.test.ts`.

| Page | What it covers |
| --- | --- |
| [Backend commands](commands.md) | All 76 Tauri commands, where they are defined, and which screens call them. Checked by `tests/unit/architectureMap.test.ts`. |
| [Browser extension and native helper](extension.md) | The extension's actions, the helper's requests, and which ones a test drives. Checked by the same test. |
| [Visual baselines](visual.md) | The 63 screens captured from the real app, how captures are kept repeatable, the comparison rules and the checks that prove they catch real changes. Listed images checked by the same test. |
| [Visual audit](audit.md) | 17 findings from the captured screens: measured contrast, names and target sizes, plus a full-resolution review. Each has its evidence and status. Cited screens checked by the same test. |
| [Claims ledger](claims.md) | 53 claims from the README, release notes, website and the app's own screens, each rated Verified, Partial, Unproven or False with its evidence. Citations and totals checked by the same test. |
| [Workflows](../workflows.md) | Every user workflow and the end-to-end test that verifies it. Checked by `tests/unit/workflowInventory.test.ts`. |

## Layers

```mermaid
flowchart TB
  subgraph UI["Desktop interface (React, TypeScript, Vite)"]
    Pages["Pages: Prompts, Inbox, Clip queue, Settings,<br/>Text inspector, Libraries, A/B testing, Privacy"]
    Deck["Command Deck window<br/>and command palette"]
  end
  subgraph Rust["Rust backend (Tauri 1)"]
    Cmds["76 commands<br/>(main.rs generate_handler!)"]
    Mods["db · capture · resolver · files · data · workspace<br/>app_contexts · deck · dock · tray · window · instance"]
  end
  DB[("promptpro.db (SQLite, not encrypted)")]
  OS["Operating system: clipboard, global shortcuts,<br/>Dock menu (macOS), tray, accessibility"]
  subgraph Browser["Chrome extension (Manifest V3)"]
    Panel["Side panel"] --> BG["Background worker"]
  end
  Host["promptpro-host<br/>(native messaging helper)"]
  Cli["promptpro-cli<br/>(terminal, scripts, MCP)"]

  Pages -- "invoke()" --> Cmds
  Deck -- "invoke()" --> Cmds
  Cmds --> Mods
  Mods --> DB
  Mods --> OS
  BG -- "length-prefixed JSON over stdio" --> Host
  Host --> DB
  Cli -- "read-only, except<br/>add, edit, favorite, delete,<br/>restore, import and mcp --allow-write" --> DB
```

The app, the helper and the command line program are separate processes that share one database file; the command line program opens it read-only, except for `add`, `edit`, `favorite`, `delete`, `checkpoint`, `restore`, `import`, `wait --take`, `compare --save`, `mcp --allow-write` and the commands that change categories, contexts, libraries, pinned clips or the Inbox. The extension never reaches the app directly. Only `promptpro-cli compare` (`src-tauri/src/cli/compare.rs`) opens a network connection, to Ollama on the same computer.

## Rust modules

| Module | Role (from its own doc comment or code) |
| --- | --- |
| `db.rs` | SQLite schema and queries. |
| `capture.rs` | Clipboard capture into the Inbox. |
| `resolver.rs` | Template resolution: `{{clipboard}}`, variables, directives. |
| `files.rs` | Prompts as a folder of Markdown files, kept in sync with the database both ways. |
| `data.rs` | When backups are made, and the dialogs for export and import. `backup.rs` writes the backups and `transfer.rs` reads and writes the export file, for the app and the command line. |
| `completion.rs` | Shell completion for the command line: the zsh, bash and fish scripts, and the quoting of what bash is given. |
| `workspace.rs` | Scratchpad and pins, stored in the database. |
| `app_contexts.rs` | Per-app rules: while an app is frontmost, the Command Deck lists that rule's context. |
| `instance.rs` | Command-line flags (`--deck`, `--new-prompt`, `--toggle-capture`) and the single running instance. |
| `deck.rs`, `dock.rs`, `tray.rs`, `window.rs` | The Command Deck window, the macOS Dock menu, the tray icon and window handling. |
| `live.rs` | Watches the library for changes made by the command line, an agent or the extension, and tells the window to reload. |
| `services.rs` | The macOS Services menu item Save Selection as Prompt, declared in `src-tauri/Info.plist`. |
| `terminator.rs` | Writes the Terminator plugin (`src-tauri/terminator/promptpro.py`) that adds Save Selection as Prompt to Terminator's right-click menu on Linux. |
| `native_host.rs` | Registers the extension helper with Chrome, Chromium, Brave and Edge when the app starts. |
| `encryption.rs` | Encryption helpers used only by the library encryption commands, which no screen calls. |
| `bin/promptpro_host.rs` | The helper binary the extension talks to. |

## Data

`promptpro.db` lives in `~/Library/Application Support/com.promptpro.dev/` on macOS and `~/.local/share/com.promptpro.dev/` on Linux. It has 14 tables: `prompts`, `prompt_versions`, `deleted_prompts`, `prompt_hotkeys`, `contexts`, `app_contexts`, `libraries`, `library_prompts`, `shared_libraries`, `experiments`, `experiment_variants`, `experiment_logs`, `inbox` and `settings`. `shared_libraries` comes from an unshipped sharing design; no screen shares a library with another person.

## How the evidence is organised

The exhibit sorts every detail along five axes. Each axis shows how far it is covered; anything not yet covered is marked as such.

| Axis | Question it answers | Status |
| --- | --- | --- |
| Surfaces | Where can a person see or touch PromptPro? Main-window pages, the Command Deck and palette, dialogs and toasts, the extension, the helper, OS touchpoints. | Listed above; one capture of each in the [exhibit](exhibit.md). |
| Visual details | On each surface: layout, type, theme (dark and light), icons, wording, states (empty, loading, filled, error, disabled, focus), phone width, accessibility, feedback. | 63 enforced baselines: every page empty and filled in both themes, every page longer than the window in full, the editor, Live Preview, palette and Deck in both themes, every page at phone width, and keyboard focus on a button ([visual](visual.md)). Listed as manual, with the reason: native dialogs, tray, Dock, extension side panel, hover and the picture-loading state. |
| Layers | Which code runs, from screen to command to module to database or OS? | This page and [commands](commands.md). |
| Evidence | For each workflow and screen: verified on Linux, verified on macOS, visual baseline, checked by hand, or untested. | Workflows: [workflows.md](../workflows.md). Screens: each surface with its workflows and findings in the [exhibit](exhibit.md). |
| Claims | Is every statement in the README, website, manual, release notes and the app itself backed by evidence? | [Claims ledger](claims.md): 35 verified, 16 partial, 0 unproven, 4 false. False and unproven claims are corrected here or ticketed. |

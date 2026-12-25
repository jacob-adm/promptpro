# Backend commands

The desktop interface talks to the Rust backend through Tauri commands. This page lists every command the app registers (the `generate_handler!` list in `src-tauri/src/main.rs`), where it is defined, and which interface files call it.

`tests/unit/architectureMap.test.ts` recomputes these tables from the source and fails if a command is missing, extra, or listed with the wrong callers.

**96 commands are registered. 16 of them are not called by the interface**, marked **none** below. A caller counts only if the app actually loads it: a file reached through imports from `src/main.tsx`. The uncalled commands are still compiled in and can be invoked from the webview, but no screen uses them.

Five of them are library encryption commands that no screen calls. The database itself is plain SQLite, and the interface makes no encryption claim.

## Versions

| Command | Defined in | Called from the interface |
| --- | --- | --- |
| `create_prompt_version` | `src-tauri/src/main.rs` | `src/state/versionStore.ts` |
| `get_prompt_versions` | `src-tauri/src/main.rs` | `src/state/versionStore.ts` |
| `get_version_comparison` | `src-tauri/src/main.rs` | **none** |

## Libraries and sharing

| Command | Defined in | Called from the interface |
| --- | --- | --- |
| `add_prompt_to_library` | `src-tauri/src/main.rs` | `src/state/libraryStore.ts` |
| `create_library` | `src-tauri/src/main.rs` | `src/state/libraryStore.ts` |
| `decrypt_library_data` | `src-tauri/src/main.rs` | **none** |
| `encrypt_library_data` | `src-tauri/src/main.rs` | **none** |
| `generate_library_encryption_key` | `src-tauri/src/main.rs` | **none** |
| `get_libraries` | `src-tauri/src/main.rs` | `src/state/libraryStore.ts` |
| `get_library_encryption_key` | `src-tauri/src/main.rs` | **none** |
| `get_library_permissions` | `src-tauri/src/main.rs` | **none** |
| `get_library_prompts` | `src-tauri/src/main.rs` | `src/components/LibraryPrompts.tsx` |
| `remove_prompt_from_library` | `src-tauri/src/main.rs` | `src/state/libraryStore.ts` |
| `revoke_library_access` | `src-tauri/src/main.rs` | `src/state/libraryStore.ts` |
| `share_library` | `src-tauri/src/main.rs` | `src/state/libraryStore.ts` |
| `store_library_encryption_key` | `src-tauri/src/main.rs` | **none** |

## A/B experiments

| Command | Defined in | Called from the interface |
| --- | --- | --- |
| `add_variant_to_experiment` | `src-tauri/src/main.rs` | `src/state/experimentStore.ts` |
| `create_experiment` | `src-tauri/src/main.rs` | `src/state/experimentStore.ts` |
| `get_experiment_results` | `src-tauri/src/main.rs` | `src/state/experimentStore.ts` |
| `get_experiment_stats` | `src-tauri/src/main.rs` | `src/state/experimentStore.ts` |
| `get_comparisons` | `src-tauri/src/main.rs` | `src/components/Comparisons.tsx` |
| `choose_comparison_answer` | `src-tauri/src/main.rs` | `src/components/Comparisons.tsx` |
| `delete_comparison` | `src-tauri/src/main.rs` | `src/components/Comparisons.tsx` |
| `get_experiment_variants` | `src-tauri/src/main.rs` | `src/state/experimentStore.ts` |
| `get_experiments` | `src-tauri/src/main.rs` | `src/state/experimentStore.ts` |
| `log_experiment_result` | `src-tauri/src/main.rs` | `src/state/experimentStore.ts` |

## App rules (context by app)

| Command | Defined in | Called from the interface |
| --- | --- | --- |
| `delete_app_context` | `src-tauri/src/app_contexts.rs` | `src/components/AppRules.tsx` |
| `get_app_contexts` | `src-tauri/src/app_contexts.rs` | `src/components/AppRules.tsx` |
| `set_app_context` | `src-tauri/src/app_contexts.rs` | `src/components/AppRules.tsx` |

## Contexts

| Command | Defined in | Called from the interface |
| --- | --- | --- |
| `create_context` | `src-tauri/src/main.rs` | `src/state/contextStore.ts` |
| `delete_context` | `src-tauri/src/main.rs` | `src/state/contextStore.ts` |
| `get_contexts` | `src-tauri/src/main.rs` | `src/deck/DeckWindow.tsx`, `src/state/contextStore.ts` |
| `get_prompts_by_context` | `src-tauri/src/main.rs` | **none** |
| `rename_context` | `src-tauri/src/main.rs` | `src/state/contextStore.ts` |

## Capture and Inbox

| Command | Defined in | Called from the interface |
| --- | --- | --- |
| `delete_inbox_item` | `src-tauri/src/capture.rs` | `src/pages/InboxPage.tsx` |
| `empty_inbox_trash` | `src-tauri/src/capture.rs` | `src/pages/InboxPage.tsx` |
| `get_theme` | `src-tauri/src/capture.rs` | `src/state/themeStore.ts` |
| `set_theme` | `src-tauri/src/capture.rs` | `src/state/themeStore.ts` |
| `get_capture_settings` | `src-tauri/src/capture.rs` | `src/components/FirstRunCapture.tsx`, `src/pages/InboxPage.tsx`, `src/state/workspace.ts` |
| `get_inbox` | `src-tauri/src/capture.rs` | `src/components/AppRules.tsx`, `src/deck/DeckWindow.tsx`, `src/pages/InboxPage.tsx` |
| `get_inbox_image` | `src-tauri/src/capture.rs` | `src/components/InboxImage.tsx` |
| `paste_inbox_item` | `src-tauri/src/deck.rs` | `src/deck/DeckWindow.tsx` |
| `promote_inbox_item` | `src-tauri/src/capture.rs` | `src/pages/InboxPage.tsx` |
| `restore_inbox_item` | `src-tauri/src/capture.rs` | `src/pages/InboxPage.tsx` |
| `set_capture_settings` | `src-tauri/src/capture.rs` | `src/components/FirstRunCapture.tsx`, `src/pages/InboxPage.tsx`, `src/state/workspace.ts` |

## Clip queue and Scratchpad

| Command | Defined in | Called from the interface |
| --- | --- | --- |
| `get_clip_queue` | `src-tauri/src/deck.rs` | `src/App.tsx` |
| `get_pins` | `src-tauri/src/workspace.rs` | `src/state/securityStore.ts` |
| `get_scratchpad` | `src-tauri/src/workspace.rs` | `src/state/securityStore.ts`, `src/state/workspace.ts` |
| `pin_text` | `src-tauri/src/workspace.rs` | `src/state/securityStore.ts`, `src/state/workspace.ts` |
| `set_clip_queue` | `src-tauri/src/deck.rs` | `src/App.tsx` |
| `set_scratchpad` | `src-tauri/src/workspace.rs` | `src/state/securityStore.ts`, `src/state/workspace.ts` |
| `take_clips_to_add` | `src-tauri/src/deck.rs` | `src/App.tsx` |
| `unpin_text` | `src-tauri/src/workspace.rs` | `src/state/securityStore.ts` |

## Command Deck and hotkeys

| Command | Defined in | Called from the interface |
| --- | --- | --- |
| `get_deck_target` | `src-tauri/src/app_contexts.rs` | `src/deck/DeckWindow.tsx` |
| `get_prompt_hotkeys` | `src-tauri/src/deck.rs` | `src/deck/HotkeyField.tsx` |
| `hide_deck` | `src-tauri/src/deck.rs` | `src/deck/DeckWindow.tsx` |
| `set_prompt_hotkey` | `src-tauri/src/deck.rs` | `src/deck/HotkeyField.tsx` |
| `show_notice` | `src-tauri/src/deck.rs` | `src/App.tsx` |
| `take_new_prompt_request` | `src-tauri/src/dock.rs` | `src/App.tsx` |

## Data, backup and files

| Command | Defined in | Called from the interface |
| --- | --- | --- |
| `backup_now` | `src-tauri/src/data.rs` | `src/pages/SettingsPage.tsx` |
| `export_prompts` | `src-tauri/src/data.rs` | `src/pages/SettingsPage.tsx` |
| `get_data_info` | `src-tauri/src/data.rs` | `src/pages/SettingsPage.tsx` |
| `get_prompts_folder` | `src-tauri/src/files.rs` | `src/pages/SettingsPage.tsx` |
| `import_prompts` | `src-tauri/src/data.rs` | `src/pages/SettingsPage.tsx` |
| `reveal_path` | `src-tauri/src/files.rs` | `src/pages/SettingsPage.tsx` |
| `save_text_file` | `src-tauri/src/data.rs` | `src/utils/saveTextFile.ts` |
| `set_prompts_folder` | `src-tauri/src/files.rs` | `src/pages/SettingsPage.tsx` |

## Prompts

| Command | Defined in | Called from the interface |
| --- | --- | --- |
| `copy_prompt` | `src-tauri/src/deck.rs` | `src/components/PromptList.tsx` |
| `copy_text` | `src-tauri/src/deck.rs` | `src/utils/clipboard.ts` |
| `read_text` | `src-tauri/src/deck.rs` | `src/utils/clipboard.ts` |
| `get_always_strip` | `src-tauri/src/deck.rs` | `src/pages/SettingsPage.tsx` |
| `set_always_strip` | `src-tauri/src/deck.rs` | `src/deck/DeckWindow.tsx`, `src/pages/SettingsPage.tsx` |
| `allow_prompt` | `src-tauri/src/deck.rs` | `src/deck/DeckWindow.tsx` |
| `copy_to_clipboard` | `src-tauri/src/main.rs` | **none** |
| `create_prompt` | `src-tauri/src/main.rs` | `src/state/promptStore.ts` |
| `deck_fill` | `src-tauri/src/deck.rs` | `src/deck/DeckWindow.tsx` |
| `delete_prompt` | `src-tauri/src/main.rs` | `src/state/promptStore.ts` |
| `get_deleted_prompts` | `src-tauri/src/main.rs` | `src/components/DeletedPrompts.tsx` |
| `restore_deleted_prompt` | `src-tauri/src/main.rs` | `src/components/DeletedPrompts.tsx` |
| `purge_deleted_prompts` | `src-tauri/src/main.rs` | `src/components/DeletedPrompts.tsx` |
| `get_categories` | `src-tauri/src/main.rs` | **none** |
| `get_favorite_prompts` | `src-tauri/src/main.rs` | **none** |
| `get_last_used_prompt` | `src-tauri/src/main.rs` | **none** |
| `get_prompts` | `src-tauri/src/main.rs` | `src/deck/DeckWindow.tsx`, `src/state/promptStore.ts` |
| `get_recent_prompts` | `src-tauri/src/main.rs` | **none** |
| `inject_prompt` | `src-tauri/src/deck.rs` | `src/deck/DeckWindow.tsx` |
| `open_prompt` | `src-tauri/src/main.rs` | **none** |
| `open_prompt_in_editor` | `src-tauri/src/files.rs` | `src/components/PromptEditor.tsx` |
| `preview_prompt` | `src-tauri/src/deck.rs` | `src/deck/DeckWindow.tsx` |
| `preview_template` | `src-tauri/src/deck.rs` | `src/components/PromptEditor.tsx`, `src/deck/DeckWindow.tsx` |
| `prompt_permission` | `src-tauri/src/deck.rs` | `src/deck/DeckWindow.tsx` |
| `prompt_variables` | `src-tauri/src/deck.rs` | `src/deck/DeckWindow.tsx` |
| `search_prompts` | `src-tauri/src/main.rs` | **none** |
| `toggle_favorite` | `src-tauri/src/main.rs` | `src/state/promptStore.ts` |
| `update_last_used` | `src-tauri/src/main.rs` | **none** |
| `update_prompt` | `src-tauri/src/main.rs` | `src/state/promptStore.ts` |

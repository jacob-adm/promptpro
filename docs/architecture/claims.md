# Claims ledger

Every claim PromptPro makes about itself, rated against evidence. Sources: [README](../../README.md), [release notes](../../RELEASE_NOTES.md), the [manual](../manual/README.md), the website (promptpro.godaddysites.com) and the app's own screens. Checked on 2026-11-22 against `main`.

| Rating | Meaning |
| --- | --- |
| **Verified** | A test proves it: an end-to-end workflow (W-ID) that drives the real app, or a named unit test. |
| **Partial** | Part is proven, or it is shown by reading the code or config but no test checks it. |
| **Unproven** | Nothing proves it yet. |
| **False** | The code or the facts say otherwise. |

`tests/unit/architectureMap.test.ts` checks that every workflow, file and test cited below exists, and that a claim rated Verified on a workflow cites only workflows with status `verified`.

The manual is not listed claim by claim: `tests/unit/userManual.test.ts` already allows it to describe only workflows in [workflows.md](../workflows.md).

## README

| Claim | Rating | Evidence |
| --- | --- | --- |
| Create prompts, sort them into categories and contexts, mark favorites, search by text | Verified | W-01, W-06, W-07, W-04, W-05 |
| Keep a version history you can restore from | Verified | W-10, W-131 |
| Prompts can contain placeholders such as `{{clipboard}}` | Verified | W-08 |
| Text and images you copy land in an Inbox; pause capture; restore from the trash; turn any item into a prompt | Verified | W-20, W-25, W-21, W-22, W-24 |
| Clip queue: copy clips out one at a time, pin them, clean them up, keep notes in the Scratchpad | Verified | W-30, W-32, W-35, W-34 |
| Text inspector: counts, line tools, JSON, URL encoding, secret warning | Verified | W-40, W-41, W-42 |
| Find a prompt in the Command Deck and copy it; Cmd+K / Ctrl+K runs any command | Verified | W-51, W-54 |
| Give prompts their own hotkeys | Partial | Setting one and pressing it in any app is verified on Linux (W-62, W-112); on macOS it is checked by hand ([release checklist](../RELEASE_CHECKLIST.md)). |
| A prompt with blanks such as `{{topic}}` asks for them first | Verified | W-111 |
| Libraries and A/B testing | Verified | W-70, W-71, W-75 |
| The side panel lists the desktop library and saves into it; the helper is registered when PromptPro starts | Verified | W-90, W-91 |
| The extension saves nothing from password managers, banks or sign-in sites, and you can add your own sites | Verified | W-109, W-110 |
| Downloads are on the Releases page | False | The repository's only release, v1.0.0, is a draft. Corrected in this change. |
| Data lives in `com.promptpro.dev/promptpro.db` under Application Support (macOS) or `~/.local/share` (Linux) | Partial | Read from `src-tauri/src/db.rs`; the macOS path is used by `tests/macos/extension.macos.mjs`. |
| The database is not encrypted | Verified | `src-tauri/src/db.rs` opens plain SQLite; W-90 reads the file directly with `sqlite3`. |
| Settings shows the data folder and makes backups | Verified | W-63 |
| The helper talks over standard input and output and opens no network ports | Partial | W-90 drives it over stdio. The one networking crate, `ureq`, is used only by `promptpro-cli compare` (checked by `src-tauri/tests/cli.rs`); no test checks for open ports. |
| macOS build signed and notarized since 1.1.10; no Windows or Intel Mac build; no auto-update; not on the Chrome Web Store | Partial | `ci/macos/release.sh` signs, notarizes and checks the macOS files (`tests/unit/macRelease.test.ts`). No updater in `src-tauri/tauri.conf.json`; the build scripts in `package.json` target only `aarch64-apple-darwin` and `x86_64-unknown-linux-gnu`. Statements of absence, read from config. |

## Release notes

| Claim | Rating | Evidence |
| --- | --- | --- |
| Offline-first | Partial | No `fetch` in `src/`, no networking code in the app or the helper (checked by `src-tauri/tests/cli.rs`), and the fonts ship inside the app (`@fontsource-variable`), so the window loads nothing remotely; `tests/unit/localFonts.test.ts` checks `index.html` and the stylesheets for remote addresses. No test runs the app with the network off. |
| System tray | Partial | Checked by hand only (W-84). |
| Global hotkeys | Partial | Verified on Linux: the Deck shortcut (W-53) and prompt hotkeys (W-62, W-112). On macOS checked by hand ([release checklist](../RELEASE_CHECKLIST.md)). |
| Prompt versioning and comparison | False | Versioning is verified (W-10), but no screen compares versions: `get_version_comparison` has no caller ([commands](commands.md)). Corrected in this change. |
| Favorites and recents | Partial | Favorites: W-04. No "recents" view exists (`get_recent_prompts` has no caller); the Deck orders by last use (`src/deck/DeckWindow.tsx`). Corrected in this change. |
| Template engine: variables with choices, filters, sub-prompts, `[PROMPT=…]`, `[DATE=…]`, `[MIMIC DELAY=…]` | Verified | Unit tests in `src-tauri/src/bin/promptpro_host.rs`: `test_choice_default_resolution_in_template`, `test_apply_filter`, `test_subprompt_inclusion`, `test_mimic_and_keystroke_chords`. W-95 drives a variable and an included prompt end to end through the extension and the helper. |
| A guard blocks API keys, tokens and private keys during substitution | Verified | `src-tauri/src/resolver.rs` replaces a secret clipboard with `[PROTECTED_SECRET]`; `test_sensitive_clipboard_heuristics`, `test_secret_heuristics_and_macro_control_flags`. |
| A security audit page | Partial | The page is now called Privacy and is a secret check plus privacy facts, not an audit. Reworded in this change. |
| Extension quick palette Cmd+Shift+K and side panel Cmd+Shift+P | Partial | `chrome-extension/manifest.json` sets these on macOS and Alt+Shift elsewhere. No test presses them. Reworded in this change. |
| Extension right-click save | Partial | W-97 runs the function the menu item runs (`onContextMenuClicked` in `chrome-extension/background.js`) and finds the selection in the app. Choosing the item in Chromium's own menu is checked by hand. |
| Extension Insert types into the text box last clicked | Verified | W-96 |
| The helper connects over stdio with length-prefixed JSON | Verified | `test_read_write_message_framing`, W-90. |
| The v1.0.0 files were built by GitHub Actions run 42328002312 from the tagged commit; no CI build exists for commits after 2026-11-13 | Partial | Checked by hand on 2026-11-25: the draft release's `SHA256SUMS.txt` matches the run's artifacts (`gh run download`), and no run has succeeded since 2026-11-13 (`gh run list`). `tests/unit/releaseProvenance.test.ts` checks the notes keep this section and claim no CI build elsewhere; no test re-checks the sums. |
| Starting PromptPro registers the helper | Verified | W-91 |
| Test counts | Verified | Measured on 2026-11-25: 229 frontend tests, 97 Rust tests. |

## Website

| Claim | Rating | Evidence |
| --- | --- | --- |
| Add `{{clipboard}}` to fill a prompt with whatever you copied last, preview the result, copy it with one click | Partial | When a prompt is used from the Deck or the extension, the resolver reads the real clipboard (`src-tauri/src/resolver.rs`). The editor's Live Preview and Copy result use a fixed sample (`src/components/PromptEditor.tsx`), which W-08 and W-09 assert. |
| Text and images go to the Inbox; pause; trash you can restore; turn items into prompts | Verified | W-20, W-25, W-21, W-22, W-24 |
| Clips copied back one at a time, oldest or newest first; pins survive a restart | Verified | W-30, W-31, W-32 |
| The extension lists and saves prompts with no setup; saved prompts appear in the open app | Verified | W-90, W-91, W-92 |
| Text tools and secret warning | Verified | W-40, W-41, W-42 |
| Command Deck, Cmd+K / Ctrl+K, prompt hotkeys; Dock menu on macOS | Partial | W-51, W-53, W-54, W-85 verified; prompt hotkeys verified on Linux (W-62, W-112) and checked by hand on macOS. |
| Libraries, A/B tests, backups, a prompts folder | Verified | W-70, W-75, W-63, W-64 |
| Use case: copy once, save as a prompt, find it by searching | Verified | W-20, W-24, W-05 |
| Use case: queue release commands and copy them out one at a time | Verified | W-30 |
| Runs on macOS (Apple Silicon) and Linux (x86_64) | Verified | Linux: `ci/e2e/run.sh`. macOS: `ci/macos/run.sh` (W-85, W-90, W-91, W-92, W-100, W-152, W-153, and the extension's W-103 to W-106 and W-108 to W-110). |
| How do I get it: builds are attached to the releases | False | No release is published. |
| The extension works in Chromium-based browsers | Partial | The helper is registered for Chrome, Chromium, Brave and Edge (W-91); only Chromium is driven by a test (W-90). |
| Where are my prompts stored: a local database; Settings shows the folder and makes backups | Verified | W-63 |
| The Mac app is not signed | Partial | No signing configured in `src-tauri/tauri.conf.json`. |

## The app's own screens

| Claim | Rating | Evidence |
| --- | --- | --- |
| Privacy: no analytics or tracking, makes no network requests | Verified | `tests/e2e-app/privacy.e2e.mjs` runs the built app on Linux, saves a prompt and opens every page: no packet leaves a network interface other than loopback, and no process of the app holds a connection to another machine. `tests/macos/privacy.macos.mjs` checks the app's connections on macOS. No analytics or tracking code exists, and no page or stylesheet names a remote address (`tests/unit/localFonts.test.ts`). |
| Privacy: the database is protected by your account's file permissions | Verified | `src-tauri/src/db.rs` creates the data folder with mode 0700 and the database and its backups with mode 0600, and tightens an existing install when it opens: `the_database_and_its_folder_are_readable_only_by_their_owner`, `opening_a_database_others_could_read_makes_it_private`. The running app is checked on Linux (`tests/e2e-app/privacy.e2e.mjs`) and macOS (`tests/macos/privacy.macos.mjs`). Windows keeps the default permissions of your AppData folder. |
| Privacy: not encrypted by PromptPro | Verified | `src-tauri/src/db.rs`; W-90 reads the file with `sqlite3`. |
| Privacy: the helper is registered with Chrome, Chromium, Brave and Edge each time PromptPro starts | Verified | W-91 |
| Settings: a backup is made once a day; the newest 14, and the newest 14 made by hand, are kept | Verified | `src-tauri/src/backup.rs` (`KEEP_BACKUPS`), `one_daily_backup_that_opens_as_a_real_database_and_rolls_over`, `backups_made_by_hand_and_daily_ones_never_push_each_other_out` |
| Settings: prompt files and the library sync both ways within seconds; deleting either side deletes the other | Verified | `src-tauri/src/files.rs`: `an_edit_on_one_side_is_copied_to_the_other`, `deletions_follow_only_for_prompts_synced_before`, `end_to_end_on_disk_edit_file_then_delete_file`; W-64 |
| Clip queue: "Next to paste" marks the clip that is pasted next | Verified | W-30, W-31 check the labelled clip is the one Copy next clip gives, in both modes. Was false before the fix (audit A-01). |
| Editor: "No dynamic variables detected" for a prompt the card counts as having 1 variable | False | Audit A-05. |

## Totals

| Source | Verified | Partial | Unproven | False |
| --- | --- | --- | --- | --- |
| README | 13 | 4 | 0 | 1 |
| Release notes | 6 | 8 | 0 | 1 |
| Website | 9 | 4 | 0 | 1 |
| App screens | 7 | 0 | 0 | 1 |
| **All** | **35** | **16** | **0** | **4** |

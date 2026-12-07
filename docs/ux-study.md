# PromptPro UX Study

> **Historical snapshot (Nov 7–13, 2026):** This document records the pre-release functional and UX heuristic audits that drove v1.0.0 hardening. Most findings below have since been resolved; see [`docs/workflows.md`](workflows.md) and [`docs/USER_GUIDE.md`](USER_GUIDE.md) for current verified behavior.

Status: **historical snapshot**. Part 1 (functional audit, code pass) and Part 3 (UX heuristics) were completed during v1.0.0 development.

## Part 1 — Functional audit (code pass, 2026-11-07)

Method: static tracing of every UI route, store action, Tauri `invoke` call, tray menu item, and extension ↔ native-host message against `REQUIREMENTS.md` (user stories 1–7; that file has since been removed) and README claims. This pass finds **wiring** defects. It cannot judge visual or interaction quality, so the click-through will confirm each item.

Legend: ✅ wired end-to-end · ⚠️ partially wired or misleading · ❌ broken · ➖ missing

### Feature matrix

| Feature (source) | Status | Evidence |
| --- | --- | --- |
| Create / edit prompt (US-1) | ⚠️ | `create_prompt` and `update_prompt` exist, but if the call fails the store creates an unsaved `mockPrompt` and still shows "Prompt created successfully" (`src/state/promptStore.ts`). |
| Delete prompt (US-1) | ❌ | Frontend calls `delete_prompt`. **No such backend command.** The error is swallowed, the item disappears from the UI, and the toast says "deleted successfully". The prompt reappears on restart. |
| Search prompts (US-1) | ❌ | `pages/search.tsx` calls a missing `search_prompts`, and the page is not routed. In-list filtering in `PromptList` works. |
| Categories (US-1) | ⚠️ | Move and rename work through `update_prompt`. `get_categories` (hooks/useCategories) is missing, and `CategoriesMenu` is never mounted. |
| Context switching (US-2) | ✅ | `ContextMenu` → `get_prompts_by_context`. |
| Prompt versions (US-3) | ❌ | `versionStore` calls `get_versions` and `create_version`; the backend registers `get_prompt_versions` and `create_prompt_version`. The version sidebar and comparison cannot load or save. |
| Libraries (US-4) | ✅ | `get_libraries`, `create_library`, and add/remove prompt are wired. |
| Share libraries with teammates (US-5) | ⚠️ | `share_library` only writes an email row into the local SQLite. The app is offline-first and has no transport, so nobody receives anything, yet the UI implies sharing happened. `get_shared_libraries` is missing. |
| Tray: Open / Copy Last / Quit (US-6) | ✅ | `tray.rs` handlers are implemented. |
| Tray: Search / Recent / Favorites / Categories (US-6) | ✅ (fixed) | Originally opened `search.html`, `recent.html`, `favorites.html` and `categories.html`, which Vite never built. Replaced by Recent clips and Favorite prompts submenus built from the database, plus a Command Deck item; the dead pages were removed. |
| Favorites / Recent | ❌ | `toggle_favorite`, `get_favorite_prompts`, `get_recent_prompts`, `update_last_used`, and `copy_prompt` are all missing. Favorite toggles look like they work, but nothing persists. |
| Experiments / A-B (US-7) | ✅ | All `*_experiment*` commands are registered. The results view needs the click-through. |
| Global OS hotkeys (README) | ➖ | No global shortcut is registered anywhere in `src-tauri`. Only the Chrome extension has shortcuts (`Cmd+Shift+K`, `Cmd+Shift+P`). |
| Settings | ➖ | `pages/Settings.tsx` exists but has no route or nav entry, so users cannot reach it. |
| Clip queue, Inspector, Security audit | ✅ (wiring) | Routed in `App.tsx`. Behavior needs the click-through. |
| Extension ↔ native host | ✅ (wiring) | Every extension action (`ping`, `list_prompts`, `save_prompt`, `delete_prompt`, `toggle_favorite`, `resolve_template`, `copy_to_clipboard`, `get_clipboard`) has a host handler. The host and the app share `promptpro.db` under the same data directory on macOS and Linux. |
| Diagnostics logging | ❌ (minor) | `log_performance_issue` and `log_resource_cleanup` are missing; failures are silent. |

### Systemic findings

1. **Fake success (severity 4).** Store actions catch backend errors and apply the change locally while showing a success toast. This hides every missing command above and risks silent data loss. Fix this first. Without it, no other test result can be trusted.
2. **15 frontend → backend command mismatches (severity 4):** `copy_prompt`, `create_version`, `delete_prompt`, `get_categories`, `get_favorite_prompts`, `get_recent_prompts`, `get_shared_libraries`, `get_versions`, `log_performance_issue`, `log_resource_cleanup`, `open_prompt`, `remove_favorite`, `search_prompts`, `toggle_favorite`, `update_last_used`.
3. **Unreachable UI (severity 2):** 13 components and pages are never mounted: `AccessibleModal`, `AnalyticsDashboard`, `CategoriesMenu`, `ExperimentTracker`, `FavoritePromptsMenu`, `RecentPromptsMenu`, `TaskDashboard`, and the pages `FavoritePromptsPage`, `PromptPage`, `PromptsPage`, `RecentPromptsPage`, `Settings`, `search`. Each one should be wired in or deleted.
4. **Feature claims ahead of reality (severity 3):** README promises global hotkeys and teammate sharing. Neither works as described.
5. **Test blind spot:** 111 tests pass while all of the above is broken. Frontend tests mock `invoke`, so no test crosses the frontend–backend boundary. A contract test that checks every `invoke('<name>')` against the backend's command list would catch this whole class of bug.

## Part 2 — Click-through (pending)

Needs the Claude desktop app with Computer use turned on. It will confirm Part 1 and cover visual, interaction, and first-run behavior.

## Part 3 — UX heuristics and task flows (2026-11-13)

### Method

- **Build:** `main` 233fd4a, the first build with Tailwind compiled. Before it, every window rendered with browser defaults.
- **Rendering:** every route and the Command Deck, in headless Chrome with sample data and Tauri IPC mocked, at three sizes: the default window (800×600), 1280×820, and phone width (390×844).
- **Flows walked:** create a prompt, find and insert a prompt (Deck), capture and reuse a clip (Inbox), back up and export, prompt files.
- **Claims:** every claim the UI makes about the product was checked against the code and the data on disk.
- **Severity:** Nielsen 0–4, with the heuristic that is broken (H1 visibility of status … H10 help).

### Findings

| # | Sev | Where | Finding | Heuristic | Recommended fix |
|---|-----|-------|---------|-----------|-----------------|
| 1 | 4 | Security Shield | Says "AES-GCM-256 Storage … Encrypted at Rest". The database is plain SQLite (`SQLite format 3` header, readable with `sqlite3`). | Honesty, H2 | Remove the claim. State what is true: the data stays on this computer, and say where the backups are. |
| 2 | 4 | Library | "Share" stores an email address locally and sends nothing (see Part 1, US-5). | Honesty, H1 | Hide sharing until a real sync path exists. |
| 3 | 4 | Security Shield | Shows the native-host link to the extension as active, but the host is not installed by default. | Honesty, H1 | Show the real connection state. |
| 4 | 3 | Every page | Top nav has 8 two-line items plus a status pill. At 800 px the pill is cut off ("Shiel… Activ…"). | H8, H4 | Four primary destinations (Prompts, Inbox, Queue, Settings). Move the rest under Settings or a "More" menu. One-line labels. |
| 5 | 3 | Phone width | Below `md` the nav disappears and there is no menu button, so no other page can be reached. | H3 | Bottom tab bar or menu button below `md`. Prerequisite for phone support. |
| 6 | 3 | Library, A/B Testing | Legacy components ignore the theme: white cards on the dark theme, dark grey inputs, and a page title with contrast below 2:1. | H4, WCAG 1.4.3 | Restyle with the app tokens (`bg-surface`, `text-primary`, `border-border`). |
| 7 | 3 | Studio, Queue, Inspector, editor | Another product's name and jargon in the UI: 32 mentions in 7 components. Examples: an engine label under the logo, a queue manager title, a directives heading, "[POPCLIP]", "FIFO/LIFO", "payload", "Purge". | H2, brand | PromptPro's own name only. Use plain words ("Clip queue", "Oldest first"). Keep the directive syntax in a help panel. |
| 8 | 3 | Studio header | Seven unclear controls ("Studio Deck", "Ambient Stream", "Dual HUD", "Pop [0]", "Lab", a speaker icon, "⌘K Palette"). At 800×600 they push the prompt list below the fold. | H8, H6 | One toolbar with search, New and a view toggle. Move Pop and Grab to Queue and the sound setting to Settings. |
| 9 | 3 | Studio | "Contexts & Workspaces" plus "Switch by app" take a full-width panel above the prompts at 800 px. | H8 | Show contexts as filter chips beside search. Move "Switch by app" to Settings. |
| 10 | 2 | Prompt editor | Opens with 13 directive chips and a 10-line example placeholder: syntax before a text box. | H8, H10 | Start with a plain text box. Put "Insert variable" behind one button. |
| 11 | 2 | Inspector | Pre-filled with a fake JSON payload. The subtitle reads "High-performance string heuristics…". | H2 | Start empty, with a one-line hint. |
| 12 | 2 | Security Shield | Titled "Security, Privacy & Domain Shield Audit" with "Zero-trust" copy. The "Domain Shield Simulator" is a demo, not a setting. | H2 | Rename the page "Privacy". Keep only real settings and link to the Inbox filters. |
| 13 | 2 | Header | The "Shield Active · AES-256" pill repeats finding 1 on every page. | Honesty | Remove it. |
| 14 | 2 | Icons | Emoji icons (🚀 📥 🧪 🛡️) render differently on Windows, macOS and Linux and are read out oddly by screen readers. | H4, a11y | One SVG icon set with `aria-hidden`, plus text labels. |
| 15 | 1 | Deck | Under a "type" rule, Shift+Enter also typed. | H1 | Fixed. |

**Keep as is:**
- the Command Deck (after the Tailwind fix);
- the Settings page, whose language is plain and honest;
- the Inbox list.

### Plan

1. **Release blockers (sev 4):** remove the false encryption, sharing and native-host claims (findings 1–3 and 13).
2. **Structure (sev 3):**
   - Navigation, including a phone menu (findings 4 and 5).
   - Simplify the Studio header and contexts (findings 8 and 9).
   - Restyle Library and A/B (finding 6).
   - Remove borrowed product naming (finding 7).
3. **Polish (sev 1–2):** findings 10–12 and 14.
4. **Re-run:** repeat this study on real builds for macOS, Windows and Linux and on phones.

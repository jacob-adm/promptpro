# PromptPro UX study, November 2026: three lenses against current prompting practice

## Summary

This study looked at PromptPro through three lenses: a newcomer who writes everyday prompts, a prompt engineer and power user, and a reviewer of accessibility, privacy and trust. Each lens tested the real app hands-on: the macOS app with a throwaway home folder, and the Linux app and Chrome extension through the end-to-end harness. Each also read the code and researched current practice from 2025-2026 sources. All three lanes then reviewed each other's findings before this report was written.

The headline result: the core idea works. The Command Deck is fast, clear and correctly fills `{{clipboard}}`. But the app does not yet keep three promises a user relies on:

- **What you see is what you send.** The same prompt produces different text depending on where it is copied, and named variables are never asked for when a prompt is used.
- **Your clipboard stays private.** Capture starts silently and stores most credential formats in plain text. The extension's in-page picker exposes prompts and clipboard text to the host page.
- **Your work is safe.** An unsaved draft is lost on quit, deleting a prompt is permanent, and prompts-folder sync rewrites the user's own Markdown files.

The top recommendations are:

1. Fix capture and secret handling, and isolate the extension picker.
2. Treat file and auto-submit directives as permissions, and make previews side-effect free.
3. Stop losing work: drafts, deletes and synced files.
4. Use one resolver for every preview, copy and insert path, with a fill-in form for variables.
5. Make the Deck and the capture behaviour visible from the first launch.

## Method

| | Newcomer (lane A) | Prompt engineer (lane B) | Accessibility, privacy and trust (lane C) |
|---|---|---|---|
| Persona | Daily ChatGPT, Claude or Gemini user, not a prompt engineer | Writes and maintains many prompts across models; wants reuse, variables, versioning, testing and speed | Screen-reader and keyboard users; anyone who copies secrets; extension users |
| Hands-on | macOS app (CI-built debug bundle), throwaway home folder, driven through the accessibility API, three launches | Linux app through the end-to-end harness (Docker, Xvfb, WebDriver), two probe runs | Linux app, native helper and Chromium with the unpacked extension through the end-to-end harness, four runs |
| From code and screenshots | Clip queue, Settings, Libraries, A/B testing, Text inspector, palette | Hotkey and tray insert paths, file-sync conflict rule, library sharing, token estimate | Deck screen-reader behaviour, extension side panel, reduced motion, permissions |
| Research | Vendor prompting guides and launcher and text-expander tools | Prompt formats, prompt management and evaluation tools, optimisers, MCP, caching | Clipboard-privacy conventions, secret scanners, OWASP LLM risks, WCAG 2.2 and ARIA patterns, Chrome extension guidance |

- Revision tested: `main` at commit 8cdbec2.
- Dates: 2026-11-25 to 2026-11-26.
- Probe scripts ran on throwaway branches and were not merged. The product was not changed.
- Review rounds:
  - Round 1 produced the findings, with cross-checks between lanes on a shared board.
  - Round 2 had each lane review the other two (agree, disagree or needs evidence), propose merges and severity changes, and list gaps.
  - This report merges the findings and applies the review outcomes. Where a review changed a severity, the finding says so.
- Severity scale:
  - **High:** blocks, misleads or loses data.
  - **Medium:** slows or confuses most users of that lens.
  - **Low:** polish.
  - **Opportunity:** a gap against current practice.
- IDs: lane IDs are kept (A-, B-, C-). Gaps first raised in the reviews carry G- IDs.
- Evidence: "HO" means checked hands-on and "Code" means read in source only. File references are relative to the repository root.

## Findings

Final count after review: **High 9, Medium 22, Low 15** (46 merged findings), plus positive findings and opportunities.

### 1. Same prompt, different text

#### B-03 (absorbs A-01, B-02) The text you preview or copy is not the text that gets inserted (High)
- **Who it affects:** every user of templates, from `{{clipboard}}` upward.
- **Root cause:** template logic exists twice.
  - The editor's Live Preview and Copy Resolved use a TypeScript engine (`src/utils/templateResolver.ts`, 559 lines).
  - The Deck, per-prompt hotkeys, the tray and the extension helper use a Rust engine (`src-tauri/src/resolver.rs`, 1,522 lines).
  - The prompt card's Copy button uses neither and copies the raw text.
- **Observed (HO, Linux, the same templates through both engines):**

| Template | Editor preview (TypeScript) | Inserted (Rust) |
|---|---|---|
| `Summarise: {{clipboard}}`, real clipboard holds other text | built-in sample text ("Production deployment checklist verified.") | the real clipboard text |
| `{{include:<prompt id>}}` | the id string | the included prompt's text |
| `{{include:does-not-exist}}` | `does-not-exist` | empty string |
| `[PROMPT="Audience" DEFAULT="execs"]` | `execs` | the token, unchanged |
| `{{name=ada lovelace\|upper}}` | `ADA LOVELACE` | `ada lovelace\|upper` (filter text leaks) |
| `[DATE FORMAT="yyyy"]` | `yyyy` | `2026` |
| `[GUID]` | a fixed constant | a fresh UUID |

- **A-01 (HO, macOS):** the prompt card's "Copy template" button copies `{{clipboard}}` literally. The toast says "Prompt template copied to clipboard". The Deck fills the same prompt correctly (`src/components/PromptList.tsx:152-155`).
- **B-02 (HO, Linux and macOS):** Copy Resolved copies the built-in sample clipboard and the preview shows "Fully Resolved". The values come from `src/components/PromptEditor.tsx:47-48`.
  - The user guide says the preview shows the prompt filled with what is on your clipboard (`docs/USER_GUIDE.md`, "Clipboard placeholders").
  - The end-to-end test for this workflow asserts the sample text (`tests/e2e-app/prompts.e2e.mjs:210,235`), so the test passes while the guide's claim is false.
- **Review:** all three lanes agreed and kept it High. Lane C added a security reason: the preview is the only place to review what an auto-submit will send (C-05), and it is wrong.
- **Expected:** one resolver for preview, copy and insert. Values that are samples are labelled as samples. The card's Copy fills placeholders, with a separate "copy raw template" action.

#### B-01 Variables are never asked for when a prompt is used (High)
- **Who it affects:** anyone who writes `{{name}}` blanks or `[PROMPT=...]` prompts and uses them from the Deck, a hotkey or the tray.
- **Observed (HO, Linux; confirmed on macOS):**
  - Deck Alt+Enter on `write about {{topic}} for [PROMPT="Audience"] at {{tone=formal}}` copies `write about {{topic}} for [PROMPT="Audience"] at formal`. No form appears.
  - `[PROMPT="..." DEFAULT="..."]` stays literal.
  - `[PROMPTOPTIONS=...]` silently takes the first option.
  - The editor's Variables panel detects these variables, which suggests they are supported.
  - Code: `src-tauri/src/deck.rs:135` resolves with an empty variable map. The same `inject` serves hotkeys (`deck.rs:334`) and the tray (`src-tauri/src/tray.rs:174`).
- **Review:** lane C added that a prompt with `[AUTOSUBMIT]` sends the unfilled text and presses Enter (`deck.rs:169`).
- **Expected:** ask for each variable before inserting, with defaults pre-filled and required ones enforced.
  - Raycast snippets ask for `{argument}` values (https://manual.raycast.com/dynamic-placeholders).
  - espanso shows a form before expanding (https://espanso.org/docs/matches/forms).
  - MCP prompts declare named arguments, and a missing required argument is an error (https://modelcontextprotocol.io/specification/2025-11-25/server/prompts).

#### B-05 Templates fail silently (Medium)
- **Who it affects:** anyone writing more than `{{clipboard}}`.
- **Observed (HO, Linux):**
  - `Open {{topic and [PROMPT=Audience] and {{x|uppr}}` is mangled without warning. The Variables panel then offers a variable literally named `{{topic and [PROMPT}}`.
  - The unknown filter `uppr` is dropped.
  - A missing include becomes an empty string.
  - An include cycle expands five times, then leaves the token in place (`resolver.rs:871`).
  - No error, badge or toast appears in any case.
- **Review:** lane B suggested High while the two engines differ, because the preview then gives no reliable signal at all. It stays Medium on the assumption that B-03 is fixed first. Lane C noted the missing inline error is also an accessibility gap (no `role="alert"`).
- **Expected:** flag unmatched braces, unknown directives and filters, and missing or circular includes in the editor.

### 2. Capture and secrets

#### C-01 Clipboard capture stores most API keys, passwords and connection strings in plain text (High)
- **Who it affects:** anyone who copies credentials while PromptPro runs, which is the core audience of developers and AI-tool users.
- **Observed (HO, Linux):**
  - Of 10 credential-shaped strings copied in turn, 7 were captured and shown in the Inbox: an OpenAI key in an `export` line, an Anthropic key in JSON, an AWS key pair, a Stripe live key, a Google key, a `postgres://` URL with a password, and a password.
  - Only a bare `sk-proj-` key, an OpenSSH private key and a card number were skipped.
- **Code:**
  - `is_sensitive_clipboard` (`resolver.rs:646-686`) checks whether the whole trimmed clip starts with a known prefix.
  - The Inbox keeps up to 500 items in an unencrypted SQLite file (`docs/architecture/claims.md:32`).
- **Expected:** match inside text with provider rules plus keyword and entropy checks, as gitleaks (https://github.com/gitleaks/gitleaks) and detect-secrets (https://github.com/Yelp/detect-secrets) do. Mask rather than silently store.

#### C-03 Password-manager protection depends only on the front app's name (High)
- **Who it affects:** anyone using a browser-based password manager or one not on the list. On Linux, it affects everyone.
- **Observed:**
  - HO: a plain password was captured.
  - Code: a clip is skipped only when the frontmost app's name matches an ignore list (`src-tauri/src/capture.rs:68-71,107-110`).
  - On Linux the source is often "Unknown app", so the list never matches.
  - No code reads the concealed or transient pasteboard markers.
- **Review:** lane C rates the Linux case as proven and the macOS browser-extension case as code reasoning only, so it needs one macOS run. It stays High on the Linux evidence.
- **Expected:** skip items marked concealed or transient (http://nspasteboard.org/), as Maccy does by default (https://raw.githubusercontent.com/p0deje/Maccy/master/README.md). CopyQ honours the operating system's do-not-monitor formats (https://copyq-de.readthedocs.io/de/stable/security.html).

#### C-09 Capture starts silently on first launch, pictures included (High; raised from Medium in review)
- **Who it affects:** every new user.
- **Observed (HO, macOS; Code):**
  - On a fresh home folder the Inbox was already capturing and recorded text copied in another app, with no notice.
  - Defaults are `paused: false` and `capture_images: true` (`capture.rs:64-79`).
  - The only signal is a small grey "Capturing" status. The privacy filters sit in a closed section below the list (`src/pages/InboxPage.tsx:172`).
- **Review:** lane A raised it to High. Together with C-01 and C-03, a new user's passwords and keys go into an unencrypted file before they have been told capture exists.
- **Expected:** a first-run card that states what is captured, what is skipped and where it is stored, with switches for capture and for pictures. Apple has also announced user alerts for apps that read the pasteboard without interaction (https://www.macrumors.com/2025/05/12/apple-mac-apps-clipboard-change/).

#### C-07 Two secret detectors disagree; the Privacy page's check misses common AI keys (Medium)
- **Observed:**
  - Code: capture, the helper and the Deck use the Rust prefix rules. The Privacy page's "Secret check", the editor and the Text inspector use a TypeScript scanner with five rules (`src/state/securityStore.ts:171-225`). It has no `sk-` rule and no OpenSSH rule.
  - HO: the Privacy page reported "No secrets found" for an OpenAI key, an Anthropic key, an OpenSSH key and a `postgres://` URL with a password. Only a GitHub token was flagged.
- **Note:** this is the same root cause as B-03: one piece of logic kept in two languages.
- **Expected:** one detector, used by capture, the UI and the extension.

#### A-12 The Deck lists captured clips, secrets included, in a global overlay (Medium; raised from Low in review)
- **Observed (HO, macOS):**
  - Searching the Deck listed both a saved prompt and the raw clip it came from, and the two rows look alike.
  - Code: prompts are ranked before clips (`src/deck/DeckWindow.tsx:53-57`).
- **Review:** lane C raised it to Medium, because a Deck opened during a screen share can show captured keys (C-01). Lane B noted that ranking already puts prompts first. The remaining issues are look-alike rows and the exposure.
- **Expected:** group and label clips, and mask or hide likely secrets in the Deck.

#### G-01 Deleting a captured secret does not erase it (Medium; first raised in review)
- **Observed (Code):**
  - Backups are full database copies (`VACUUM INTO`, `src-tauri/src/db.rs:517`), Inbox and Trash included, and 14 are kept (`src-tauri/src/data.rs:13`).
  - There is no `secure_delete` setting and no "delete all my data" command.
  - A key captured by mistake survives deletion and Empty Trash for up to two weeks.
- **Expected:** exclude or scrub trashed and secret items from backups, and offer a full wipe.

### 3. Directives, files and trust

#### C-04 Prompt directives read and write local files, and the Deck preview runs them (High)
- **Who it affects:** anyone who imports prompts, syncs a prompts folder, or saves a colleague's prompt.
- **Observed:**
  - HO: resolving `Context: {{file:/etc/hostname}} [TOTEXTFILE="/tmp/uxc-prompt.txt"] [AUTOSUBMIT]` through the helper inlined the file, wrote the output file and returned `auto_submit: true`. Any path is allowed (`resolver.rs:1147-1194`).
  - Code: the Deck previews the highlighted prompt with the full resolver (`DeckWindow.tsx:108` → `deck.rs:128-135`), so a write happens on arrow-over. Lane B's run confirmed that the Deck preview resolves variables while an item is only highlighted. The file write on preview is code-confirmed only.
  - Import (`data.rs:113`) and folder sync bring such prompts in with no warning.
- **Expected:** previews have no side effects, and file and submit directives need confirmation. OWASP LLM01 recommends human approval for high-risk actions (https://genai.owasp.org/llmrisk/llm01-prompt-injection/).

#### C-05 Auto-submit sends clipboard and selection unseen (Medium)
- **Observed:**
  - Code: a prompt with `[AUTOSUBMIT]` and `{{clipboard}}` or `{{selection}}` sends whatever is there without showing it. The extension's built-in sample does exactly this (`chrome-extension/sidepanel/sidepanel.js:12`).
  - The selection is never secret-checked (`resolver.rs:1025`).
- **Expected:** show the resolved text before an automatic send, and label untrusted content (https://genai.owasp.org/llmrisk/llm022025-sensitive-information-disclosure/).

#### C-06 Clipboard text is substituted a second time (Low)
- **Observed (HO):** a clip containing `[SELECTION]` had that token replaced after insertion, because bracket tokens are replaced after the clipboard text is in (`resolver.rs:1457-1458`). No file or submit directive runs this way.
- **Expected:** inserted content stays verbatim.

#### B-08 `[JS]` script blocks are offered but work nowhere (Low; lowered from Medium in review)
- **Observed (HO, Linux):**
  - The editor preview prints a script error that includes the full Content Security Policy directive.
  - The real engine passes `[JS]...[/JS]` through unchanged.
  - The editor's insert panel still offers a `[JS] Script` chip.
- **Review:**
  - Lane C proposed Low, because the CSP block is the correct security outcome and only a dead entry remains.
  - Lane A held Medium, because newcomers see the chip.
  - Resolved as Low: the fix is to remove the chip and the helper code, never to allow `unsafe-eval`.

### 4. Templates and authoring

#### B-07 (absorbs A-06) The macro language is hard to discover and speaks in jargon (Medium)
- **Observed:**
  - Code: the Rust engine handles more than 50 bracket directives (a rough count of patterns in `resolver.rs`), plus `{{var=default}}`, `{{var|filter}}`, `{{include:...}}` and `{{file:...}}`.
  - The user guide documents only `{{clipboard}}`.
  - The editor's "Insert a variable or code" panel shows about 27 ALL-CAPS chips (`PromptEditor.tsx:224-305`). Their meaning is only in hover tooltips, which keyboard and touch users never see.
  - No chip offers a plain named blank such as `{{name}}`.
  - No chip warns that `[AUTOSUBMIT]` presses Enter or that `{{file:}}` reads the disk.
- **Review correction:** lane B's first count (11 chips, no `[PROMPT=]`) covered only part of the panel. Lane A's count of about 27 chips, `[PROMPT="..."]` included (`PromptEditor.tsx:285`), is correct and is used here.
- **Expected:**
  - Lead with three plain choices: what you copied, what you selected, a blank to fill in. Keep the rest under Advanced.
  - Provide an in-app reference with one example per directive, and autocomplete on `{{` and `[`.

#### A-05 Prompts have no name (Medium)
- **Observed (HO, macOS; Code):**
  - The list and the Deck show truncated first sentences ("Rewrite this email so it sounds fri...").
  - A prompt stores only text, category, context and flags (`src-tauri/src/db.rs:11-21`).
  - Screen readers hear every Deck option as a truncated body.
- **Expected:** an optional name, auto-filled from the first words. Raycast AI Commands and Gemini Gems carry a name (https://manual.raycast.com/ai/ai-commands, https://support.google.com/gemini/answer/15146780?hl=en).

#### B-06 Includes match by text prefix or category, so the wrong prompt is pulled in (Medium)
- **Observed (HO, Linux):**
  - With `SIG one: Regards, team A` and `SIG two: Cheers, team B` in the same category, both `{{include:SIG}}` and `{{include:Snippets}}` resolved to "SIG two" (`resolver.rs:907-911`).
  - Because prompts have no names (A-05), a readable include keys on another prompt's opening words and breaks when that prompt is reworded.
- **Expected:** include by stable name, optionally pinned to a version or label, as Langfuse prompt references do (https://langfuse.com/docs/prompt-management/features/composability).

#### B-13 The Variables panel hides defaults and mislabels `[PROMPT]` (Low)
- **Observed (HO):**
  - For `{{tone=formal}}` the field reads "Value for tone..." without showing `formal`.
  - `[PROMPT="Audience"]` appears as `{{Audience}}`.
  - Nothing marks which variables are required.

#### A-10 (absorbs B-14) The editor is set up for code, not prose (Low)
- **Observed (HO, both platforms):**
  - New prompts default to category "Coding" (`PromptEditor.tsx:34,56,60`).
  - The prompt box turns spell-check off and uses a monospace font.
  - Review (lane C): losing spelling cues also affects users with dyslexia.

#### B-15 The token count is characters divided by four (Low)
- **Observed (Code):** `src/pages/InspectorPage.tsx:34`, the same for every model.

### 5. Versions and experiments

#### B-09 Versions are manual snapshots with no diff, and are lost on export and in files (Medium)
- **Observed (HO, Linux):**
  - Three saves with two checkpoints gave "History (2)". Update Prompt never creates a version.
  - History lists each version's full text with no diff, compare or label.
  - The export holds only `format, version, exported_at, contexts, prompts` (`data.rs:85-92`): no versions and no libraries.
  - Editing a prompt's file, as a `git pull` would, created no version.
- **Expected:** every save is an immutable version, labels such as production point at one, rollback moves the label, and any two versions can be diffed (https://langfuse.com/docs/prompt-management/features/prompt-version-control).

#### B-10 "A/B testing" is a free-text tally, not a test (Medium)
- **Observed (HO, Linux):**
  - Results are free text, bucketed case-sensitively: logging `win`, `Win` and `win ` gave "win 2" and "Win 1".
  - Variants are pasted text, not linked to saved prompts or versions.
  - There are no inputs, no model, no stored outputs and no rates. Raw variant UUIDs are shown (`src/components/ExperimentManager.tsx:59-62,221-230`).
- **Review:** it stays Medium but is misleading, because the page name and "Results Summary" suggest measurement. Lane A suggested renaming it until it measures something.
- **Expected:** run each variant over the same test inputs and score the outputs. promptfoo does this as a prompts × inputs × models matrix with assertions (https://www.promptfoo.dev/docs/intro). Anthropic's Console evaluation tool runs `{{variable}}` test cases and compares versions side by side (https://docs.anthropic.com/en/docs/test-and-evaluate/eval-tool).

### 6. Data, export and sync

#### B-04 Prompts-folder sync rewrites hand-written frontmatter and drops unknown keys (High)
- **Who it affects:** people who keep prompts as Markdown in git, or bring them from tools that use frontmatter.
- **Observed (HO, Linux):**
  - A file with `title`, `model` and `description` frontmatter was rewritten on sync to `id`, `category: Files`, `context` and `favorite`.
  - The user's keys were deleted without notice (`src-tauri/src/files.rs:31-34,146-147`).
- **Expected:** preserve unknown keys or warn before rewriting. Formats such as Prompty keep model, parameters and typed inputs in frontmatter (https://github.com/microsoft/prompty).

#### A-08 Quitting discards an unsaved prompt, and there is no save shortcut (High; raised from Medium in review)
- **Observed:**
  - HO, macOS: a typed prompt was gone after Cmd+Q and relaunch, with no "unsaved changes" prompt.
  - Code: the only app-level key handler is Cmd/Ctrl+K (`src/App.tsx:27-28`). There is no Cmd+S or Cmd+Enter.
- **Review:** lane B raised it to High as loss of user work. Lane C added that keyboard-only users must Tab past the open chip panel to reach the save button.
- **Expected:** autosave the draft or ask before quitting, and save with Cmd+Enter or Cmd+S. Raycast's AI Command editor saves with Cmd+Enter (https://manual.raycast.com/ai/ai-commands).

#### A-09 Deleting a prompt is permanent, versions included, and the dialog does not say so (Medium)
- **Observed:**
  - HO, macOS: "Delete this prompt?" with a default OK. It does not name the prompt.
  - Code: the backend deletes the prompt, its versions, library links and hotkeys (`db.rs:617-623`).
  - The Inbox has a Trash; prompts do not. Backups are never mentioned in the UI.
- **Expected:** Undo in the toast or a prompts Trash, and a dialog that names the prompt.

#### B-11 File sync is last-writer-wins with no conflict copy (Medium, code only)
- **Observed (Code):**
  - When both sides changed, the newer modification time wins and the other side is overwritten (`files.rs:149-152`).
  - A `git checkout` stamps files with the current time, so the file wins.
  - A one-sided file edit synced correctly within 8 seconds (HO).
- **Review:** lane A asked for a timed two-sided run before confirming Medium. It is kept as Medium and marked code only.

#### B-12 Libraries only group prompts: no export, and no sharing in the UI (Low)
- **Observed (Code):**
  - A `share_library` command and store action exist (`src/state/libraryStore.ts:110`, `src-tauri/src/main.rs:333-342`), but no component calls them.
  - Lane C added: the dormant sharing code stores an email and a per-library encryption key in the same unencrypted database (`db.rs:1056-1095`).

#### G-05 "Prompts as files" can put the library on a cloud drive while the Privacy page says nothing leaves the computer (Low; first raised in review)
- **Observed (Code):** Settings suggests a synced drive for the prompts folder. The Privacy page's statement (C-08) does not mention it.

### 7. First run and findability

#### A-02 The Command Deck cannot be found from the main window (Medium; ranked first among Mediums in review)
- **Observed (HO, macOS):**
  - The navigation has no Deck entry.
  - The header's palette hint is hidden below 1024 px (`src/App.tsx:101-110`), which includes the default window.
  - The Deck shortcut appears only in the last section of Settings (`src/pages/SettingsPage.tsx:193-196`).
- **Review:** lane A asked for this to rank first among the Mediums, because without the Deck the product is a notes list with a Copy button that is itself broken for `{{clipboard}}` (A-01).
- **Expected:** show the shortcut in the empty state, after the first save and in the header at every width.

#### A-04 First run gives no orientation, and the empty state reads like a failed search (Medium)
- **Observed (HO, macOS):**
  - "No prompts found" appears above an already-open editor, giving two identical Create Prompt buttons.
  - There are no starter prompts and no word on the Deck, the Inbox or capture (`src/components/PromptList.tsx:358-360`, `src/pages/HomePage.tsx:59-64`).
- **Expected:** one Create action, a sentence on what to do and why, and optional starter prompts. Gemini ships premade Gems (https://support.google.com/gemini/answer/15146780?hl=en).

#### A-07 Jargon on the most-used screens (Medium)
- **Observed (HO):**
  - "LIVE RESOLVED GHOST PREVIEW", "Fully Resolved", "2 unresolved".
  - "Text Inspector Lab".
  - "The multi-clip queue is empty. Push new items or capture from clipboard." (`PromptEditor.tsx:320,445-460`, `src/pages/ClipQueuePage.tsx:443-445,758`).
- **Expected:** everyday words, for example "Preview" and "Filled in with what you copied".

#### C-08 Privacy and product wording overstates (Medium)
- **Observed:**
  - HO: the window title is "PromptPro - Universal Prompt Studio & Security Shield" (`index.html:8`), confirmed on both platforms.
  - Code: the Privacy page says prompts and clips never leave the computer. This is true of the app's own network use (`claims.md:80`), but the extension's purpose is to put them into third-party pages, and C-02 exposes them before any Insert.
  - Code: the extension returns a hard-coded `encryptionActive: true` (`chrome-extension/background.js:1139`) while the database is not encrypted.
- **Expected:** say what leaves and when, drop "Security Shield", and remove the hard-coded flag.

#### G-02 The Deck shortcut cannot be changed, and a clash fails silently (Medium, untested; first raised in review)
- **Observed (Code):**
  - The shortcut is a constant (`deck.rs:14`).
  - If registration fails because another app holds Cmd+Shift+Space, the only trace is a console line (`src-tauri/src/main.rs:674-676`).
  - Settings still advertises the shortcut.
- **Not tested:** this needs a second app holding the key.

#### G-03 Four ways to organise prompts, and nothing says which to use (Medium; first raised in review)
- **Observed (HO screenshots, Code):**
  - Categories, Contexts, Libraries and Favorites all organise prompts.
  - Categories are also created automatically: "Inbox" from Save as prompt (`InboxPage.tsx:99`, A-13) and "Files" from folder sync (B-04).

#### A-13 "Save as prompt" files the prompt under the category "Inbox" (Low)
- **Observed (HO, macOS):** the new prompt is categorised by where it came from, and the user is not asked to name or file it.

#### A-14 No Help menu and few native menu entries (Low)
- **Observed (HO, macOS):** there is no Help menu, no Cmd+, for Settings and no File > New Prompt. Nothing in the app links to the user guide.

### 8. Keyboard and launchers

#### A-03 (absorbs B-16) Two look-alike launchers behave differently (Medium)
- **Observed:**
  - In the Deck, Enter pastes into the previous app. In the palette (Cmd/Ctrl+K), a prompt row opens the editor and a directive row copies the directive to the clipboard (HO, Linux) instead of inserting it at the cursor.
  - The palette's tooltip calls it "Command Deck Omnibar" (`src/components/CommandDeckOmnibar.tsx:91,350`).
  - The palette has no prompt-engineering commands: a search for "version" finds nothing (HO, Linux).
- **Expected:** one name and one behaviour per launcher.

#### G-04 Deck search is a verbatim substring match (Medium, code only; first raised in review)
- **Observed (Code):** a query must appear exactly in the text or category (`DeckWindow.tsx:25-26`). "review diff" does not find "Review the diff". There is no fuzzy or word-order-free matching. With hundreds of prompts this becomes the main limit on speed.

#### A-11 The Deck search box gets macOS autocorrect bubbles (Low)
- **Observed (HO, macOS):** a correction bubble covered the first result (`DeckWindow.tsx:145-153` sets no `spellCheck` or `autoCorrect`).

### 9. Accessibility

#### C-11 Command Deck list changes are silent to screen readers (Medium, needs a screen-reader run)
- **Observed (Code):**
  - The list has `role="listbox"` and `aria-selected`, but focus stays in the input (`DeckWindow.tsx:150`), which has no combobox role or `aria-activedescendant`.
  - "Nothing matches" is not a live region.
- **Expected:** the ARIA combobox pattern (https://www.w3.org/WAI/ARIA/apg/patterns/combobox/).

#### C-13 No skip link, and Prompts has no page heading (Low)
- **Observed (HO):**
  - The Prompts page has 51 tab stops, and the first 7 are header controls.
  - There is no skip link and no h1 on Prompts. Lane A's macOS accessibility dump showed only an h2.

#### C-12 One button below text contrast in the dark theme (Low)
- **Observed (measurement):** "Add rule" is 4.47:1 against the 4.5:1 minimum (`docs/architecture/audit-measurements.json`). WCAG does not round up (https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html).

### 10. Extension

#### C-02 The in-page picker exposes the prompt library and clipboard to the web page (High)
- **Who it affects:** every extension user on the matched AI and developer sites.
- **Observed:**
  - HO, Chromium: from the page's own JavaScript, the picker's shadow root was readable.
  - The page found a private prompt by its text, opened its variables form and read the OS clipboard text from a `title` attribute.
  - Code: `attachShadow({ mode: 'open' })` at `chrome-extension/content.js:242`; full prompt texts at `:938-946`; clipboard and recent clips in attributes at `:1063-1115`.
- **Expected:** content scripts share the page DOM (https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts), and an open shadow root is readable by the page (https://developer.mozilla.org/en-US/docs/Web/API/Element/attachShadow). Private data belongs in the side panel or an extension-origin frame.

#### C-10 In-page picker: selection, toasts and focus are invisible to assistive technology (Medium)
- **Observed (HO, DOM):**
  - The search input has no role, label or `aria-activedescendant`, and options have no `aria-selected`.
  - Toasts have no live region, and the variable field has no label.
  - After Escape, focus goes to the page body.
- **Expected:** the ARIA combobox and modal dialog patterns (https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/); WCAG 4.1.3 (https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html).

#### C-14 Side panel live regions are too loud (Low)
- **Observed (Code):** whole lists are `aria-live="polite"` and every toast is assertive (`chrome-extension/sidepanel/sidepanel.html:93,157,308`).

#### C-15 The extension ignores reduced motion (Low)
- **Observed (Code):** the app honours `prefers-reduced-motion` (`src/index.css:220`), but the side panel and picker styles do not.

#### C-16 Extension reach is wider than it may need to be (Low, needs a product decision)
- **Observed (Code):** the content script is injected on 16 origins at install, including github.com, x.com and huggingface.co, plus `scripting` and `activeTab`.
- **Review:** lane B pointed out that power users paste prompts on GitHub and Hugging Face, so whether this is too wide depends on intended use.
- **Expected:** least privilege, with optional host permissions granted at runtime (https://developer.chrome.com/docs/extensions/develop/concepts/declare-permissions).

## What works well

- **The Deck's keyboard model** (B-17, absorbs A-15). Confirmed on Linux and macOS.
  - The footer reads "Enter paste · Shift+Enter type · Alt+Enter copy · ⌘/Ctrl+1–9 pick · Esc close".
  - Search filters as you type, and a preview pane shows the result.
  - Alt+Enter fills `{{clipboard}}` from the real clipboard.
  - Ranking puts the current app's context first, then recently used prompts, favourites and recent edits (`DeckWindow.tsx:22-34`).
  - Caveats from review: the preview has side effects (C-04), and it is silent to screen readers (C-11).
- **Directives inside copied content are not run** (C-05, HO). `[AUTOSUBMIT]`, `{{file:}}` and `[TOTEXTFILE]` pasted as clipboard, selection or variable text stayed literal. No file was written and nothing was auto-submitted. Detection runs on the template only (`resolver.rs:747-751`).
- **The text always ends up on the clipboard.** If a simulated keystroke fails, the prompt is still on the clipboard (`deck.rs:151-152`).
- **The editor's CSP blocks `eval`,** so template scripts cannot run in the app's web view (B-08).
- **Foundations in the app:** `lang="en"`, one `main` landmark, a visible focus ring, toasts announced through a polite live region, and reduced motion honoured (C-13, C-15).
- **Settings is written in plain, honest language** (A-15). The app's own network use is limited as documented (`claims.md:80`).
- **One-sided file sync is quick.** An edit made in a prompt's Markdown file appeared in the app within 8 seconds (B-11).

## PromptPro against current practice

These tools and formats solve different problems: some are hosted services, some are libraries, some are desktop utilities. The table compares capabilities only and is not a ranking.

| Capability | Current practice (source) | PromptPro today |
|---|---|---|
| Fill-in variables at use time | Raycast asks for `{argument}` values before inserting (https://manual.raycast.com/dynamic-placeholders); espanso shows a form (https://espanso.org/docs/matches/forms); MCP prompts declare named, required arguments (https://modelcontextprotocol.io/specification/2025-11-25/server/prompts) | Variables detected in the editor; never asked for in the Deck, hotkeys or tray (B-01) |
| One engine for preview and use | Langfuse compiles a prompt's `{{variables}}` through its SDK (https://langfuse.com/docs/prompt-management/data-model) | Two engines with different output (B-03) |
| Versioning | Langfuse: every save is an immutable version; labels such as production; rollback moves the label (https://langfuse.com/docs/prompt-management/features/prompt-version-control) | Manual checkpoints, no diff, no labels (B-09) |
| Composition | Langfuse prompt references by name with a pinned version or label (https://langfuse.com/docs/prompt-management/features/composability) | `{{include:}}` by id, category or text prefix; first match wins (B-06) |
| Evaluation | promptfoo: prompts × inputs × models with assertions, suited to CI (https://www.promptfoo.dev/docs/intro); Anthropic Console: `{{variable}}` test cases and side-by-side versions (https://docs.anthropic.com/en/docs/test-and-evaluate/eval-tool) | Free-text tally per variant (B-10) |
| Prompt optimisation | Anthropic prompt improver (https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompt-improver); DSPy optimizers such as MIPROv2 and GEPA tune instructions against a metric (https://dspy.ai/learn/optimization/optimizers, https://arxiv.org/abs/2507.19457) | None |
| Prompt files | Prompty: Markdown with YAML frontmatter for model, parameters and typed inputs (https://github.com/microsoft/prompty); POML: markup with semantic components and templating (https://github.com/microsoft/poml) | Markdown with four frontmatter keys; other keys are dropped (B-04) |
| Stored prompts in vendor APIs | OpenAI is retiring reusable prompt objects; the shutdown is scheduled for 2026-11-30, and it advises keeping prompts in code (https://developers.openai.com/api/docs/guides/prompting/migrate-from-prompt-object) | A local, file-backed library fits this direction once B-04 and B-11 are fixed |
| Structured prompts | Anthropic recommends separate XML tags for instructions, context, examples and inputs, and long documents above the query (https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices) | Plain text; no scaffolds |
| Plain-language prompting for everyday users | OpenAI's current guidance: describe the result in your own words (https://learn.chatgpt.com/docs/prompting); Google frames persona, task, context and format (https://services.google.com/fh/files/misc/gemini-for-google-workspace-prompting-guide-101.pdf) | Macro-first insert panel (B-07); no starter prompts (A-04) |
| Reaching AI clients | MCP prompts surface as user-chosen slash commands (https://modelcontextprotocol.io/specification/2025-11-25/server/prompts) | Clipboard, simulated keys and a browser extension |
| Caching and context | Prompt caching needs a byte-identical prefix with stable content first (https://platform.claude.com/docs/en/build-with-claude/prompt-caching); context is a limited budget (https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents) | Token estimate is characters ÷ 4 (B-15); no placement hints |
| Clipboard privacy | Concealed and transient markers (http://nspasteboard.org/), honoured by Maccy (https://raw.githubusercontent.com/p0deje/Maccy/master/README.md) and CopyQ (https://copyq-de.readthedocs.io/de/stable/security.html); Alfred ignores secure fields (https://www.alfredapp.com/help/features/snippets/) | App-name list only (C-03) |
| Secret detection | gitleaks and detect-secrets match inside text with rules, keywords and entropy (https://github.com/gitleaks/gitleaks, https://github.com/Yelp/detect-secrets) | Prefix match on the whole clip; two detectors (C-01, C-07) |
| Extension isolation | Page scripts see DOM that content scripts add (https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts) | Open shadow root holds prompt and clipboard text (C-02) |

## Recommendations, ranked

| # | Recommendation | Resolves | Size |
|---|---|---|---|
| 1 | **Stop keeping secrets.** One shared detector (Rust, exposed to the UI and the extension) that matches inside text with provider rules plus keyword and entropy checks. Honour concealed and transient markers before the app-name list. Mask likely secrets in the Inbox and Deck. Keep trashed and secret items out of backups, and add a full wipe. | C-01, C-03, C-07, A-12, G-01 | Medium |
| 2 | **Isolate the extension picker.** Move it into an extension-origin frame or the side panel. At minimum, use a closed shadow root and keep clipboard text out of attributes. | C-02 | Medium |
| 3 | **Treat file and submit directives as permissions.** Make every preview side-effect free. Flag `{{file:}}`, `[TOTEXTFILE]` and `[AUTOSUBMIT]` on import and sync, confirm once per prompt, restrict paths, and show the resolved text before any automatic send. | C-04, C-05, C-06 | Medium |
| 4 | **Never rewrite the user's files silently.** Preserve unknown frontmatter. When both sides changed, keep a conflict copy rather than overwriting. | B-04, B-11 | Small to medium |
| 5 | **Stop losing work.** Autosave drafts or ask before quitting; save with Cmd+S or Cmd+Enter; Undo or Trash for deleted prompts; a version on every save. | A-08, A-09, B-09 | Medium |
| 6 | **Ask before capturing.** Show a first-run card on what is captured, what is skipped and where it is stored, with switches for capture and pictures. Make the status visible. | C-09 | Small |
| 7 | **One resolver for every path.** The editor preview calls the Rust resolver (`preview_prompt` exists) with the real clipboard or clearly labelled samples. The card's Copy fills placeholders. Fix the Rust filter-with-default case. Add inline errors for malformed templates. Remove `[JS]`. | B-03 (A-01, B-02), B-05, B-08 | Medium to large |
| 8 | **Fill-in form at use time.** In the Deck, hotkey and tray paths, ask for each variable with defaults shown and required ones enforced. This is also where review-before-send happens (item 3). | B-01, B-13 | Medium |
| 9 | **Names for prompts and stable includes.** Add an optional name, auto-filled, shown in the list and Deck, and use it for includes. | A-05, B-06 | Medium |
| 10 | **First run and findability.** One Create action, starter prompts, the Deck shortcut visible at every width, plain wording, no "Security Shield", a Help menu, a configurable Deck shortcut with a visible error on clash, and guidance on categories, contexts and libraries. | A-02, A-04, A-07, A-13, A-14, C-08, G-02, G-03, G-05, A-10 | Medium |
| 11 | **Launchers and keyboard.** One name and behaviour per launcher, word-order-free and fuzzy Deck search, the combobox pattern in the Deck and picker, a skip link, and no autocorrect in the Deck. | A-03, A-11, G-04, C-10, C-11, C-13 | Medium |
| 12 | **Teach the syntax.** Plain choices first, a reference with examples, autocomplete on `{{` and `[`, and visible descriptions on chips. | B-07 | Small to medium |
| 13 | **Accessibility polish.** Contrast fix, calmer live regions in the side panel, reduced motion in the extension. | C-12, C-14, C-15 | Small |

### Opportunities (after the fixes above)

| Opportunity | Basis | Size |
|---|---|---|
| Real evaluation: store test inputs per experiment, record or paste outputs per variant, score with fixed criteria; optionally export a promptfoo configuration. Until then, rename "A/B testing". | B-10; promptfoo, Anthropic evaluation tool | Medium to large |
| Version labels and a diff between any two versions; include by label. | B-09, B-06; Langfuse | Medium |
| Serve the library as an MCP prompts server, so prompts appear as slash commands in MCP clients, with typed arguments. | MCP prompts specification | Medium |
| Prompt files with name, description, typed inputs and optional model, close to Prompty, so the library works with git and other tools. | B-04; Prompty | Medium |
| Structured-prompt scaffolds (instructions, context, examples, input blocks) and starter prompts written to current plain-language guidance. | A-04; Anthropic, OpenAI and Google guides | Small |
| Cache and context hints: warn when a variable precedes a long static block; model-specific token counts. | B-15; Anthropic caching and context engineering | Small to medium |
| An opt-in "improve this prompt" step, in plain language for newcomers, with a hand-off to optimisers once test data exists. | Anthropic prompt improver; DSPy; Gemini instruction rewriting | Medium |
| Abbreviation triggers per prompt, as text expanders offer. | Alfred, espanso | Medium |

## Not tested, open questions and disagreements

### Not tested
- **Screen readers:** no lane ran VoiceOver or Orca. The accessibility results (C-10, C-11, C-13) come from DOM checks and code. WCAG 2.1.1, 4.1.2 and 4.1.3 are covered only at that level. This is the largest remaining gap.
- **Real OS keystrokes:** the Linux harness dispatches DOM events, so paste and type into another app (Deck Enter and Shift+Enter, `[AUTOSUBMIT]`, `[MIMIC]`, `[KEYS]`) and global shortcuts were not exercised. On macOS, the first Deck insert without the Accessibility grant and its message (`deck.rs:43-44`) was not observed by anyone. It is a manual check.
- **Password managers:** no real password-manager copy was tested on macOS (C-03). The lane did not use other apps.
- **Windows,** high-contrast or forced-colours mode, 200% text zoom, and the extension side panel's own keyboard order were not checked.
- **Scale:** no lane tested hundreds of prompts or a full 500-item Inbox in the Deck.
- **Import and backup restore:** the import merge ("newer edit wins", `data.rs:269`) and restoring a backup were not exercised.
- **Installation:** there is no published release, the macOS build is unsigned and the extension loads unpacked (README). The newcomer lane notes this is the first barrier for the target user. It is release work rather than a UI defect.

### Open questions (needs evidence)
- **macOS accessibility stall:** on macOS the accessibility tree stopped answering (over 100 seconds, three times) while the editor showed the Variables panel and live preview.
  - Lane C found no re-render loop on Linux: no DOM mutations in 2 seconds and the main thread stayed free.
  - Candidate causes not yet excluded: the animated status dots (`PromptEditor.tsx:317,450`) and the variables effect (`PromptEditor.tsx:80-90`).
  - Suggested check: retry with Reduce Motion on. If confirmed, it would block VoiceOver users and be High.
- **C-03, macOS case:** the browser-extension password case is code reasoning only.
- **C-11:** needs a screen-reader run to confirm the silence.
- **B-11:** needs a timed two-sided edit.
- **C-16:** needs a product decision on which sites the extension is for.
- **G-02:** the shortcut clash needs a second app holding the key.
- **G-04:** a one-line probe would confirm the substring behaviour seen in code.

### Disagreements and how they were resolved
- **B-07 chip count:** lane B counted 11 chips with no `[PROMPT=]`; lane A counted about 27, `[PROMPT="..."]` included. Lane A's count is correct (the panel has more groups below the first), and the finding uses it. The conclusion did not change.
- **B-08 severity:** lane C proposed Low and lane A held Medium. Resolved as Low, because the block is correct and the fix is removal of a dead entry.
- **A-12 severity:** lane C raised it to Medium for secret exposure. Lane B noted that prompts already rank before clips. Resolved as Medium on the privacy consequence, with the ranking fact recorded.
- **C-09 severity:** lane A raised it to High. The other lanes did not object. Accepted.
- **A-08 severity:** lane B raised it to High as loss of work. Lane C supported the keyboard angle. Accepted.
- **B-05 severity:** lane B suggested High while the engines differ. Kept Medium on the assumption that recommendation 7 lands first.
- **Positive Deck finding:** lane B proposed A-15 as carrier; lanes A and C proposed B-17. B-17 carries it, with lane C's caveats.

## Sources

Fetched or searched 2026-11-25. Summaries are the study's own.

- https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices
- https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/overview
- https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompt-improver
- https://platform.claude.com/docs/en/build-with-claude/prompt-caching
- https://docs.anthropic.com/en/docs/test-and-evaluate/eval-tool
- https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents
- https://support.claude.com/en/articles/10185728-understanding-claude-s-personalization-features
- https://learn.chatgpt.com/docs/prompting
- https://help.openai.com/en/articles/10169521
- https://developers.openai.com/api/docs/guides/prompting/migrate-from-prompt-object
- https://support.google.com/gemini/answer/15146780?hl=en
- https://services.google.com/fh/files/misc/gemini-for-google-workspace-prompting-guide-101.pdf
- https://support.apple.com/guide/mac-help/use-writing-tools-mchldcd6c260/mac
- https://modelcontextprotocol.io/specification/2025-11-25/server/prompts
- https://langfuse.com/docs/prompt-management/features/prompt-version-control
- https://langfuse.com/docs/prompt-management/data-model
- https://langfuse.com/docs/prompt-management/features/composability
- https://www.promptfoo.dev/docs/intro
- https://dspy.ai/learn/optimization/optimizers
- https://dspy.ai/diving-deeper/choosing-an-optimizer/
- https://arxiv.org/abs/2507.19457
- https://github.com/microsoft/poml
- https://github.com/microsoft/prompty
- https://manual.raycast.com/dynamic-placeholders
- https://manual.raycast.com/ai/ai-commands
- https://espanso.org/docs/matches/forms
- https://espanso.org/docs/matches/variables
- https://textexpander.com/blog/how-to-use-chatgpt-with-textexpander
- https://www.alfredapp.com/help/features/snippets/
- http://nspasteboard.org/
- https://raw.githubusercontent.com/p0deje/Maccy/master/README.md
- https://copyq-de.readthedocs.io/de/stable/security.html
- https://community.bitwarden.com/t/dont-store-password-in-windows-10-clipboard-history-cloud-clipboard/3876
- https://www.macrumors.com/2025/05/12/apple-mac-apps-clipboard-change/
- https://mjtsai.com/blog/2025/05/12/pasteboard-privacy-preview-in-macos-15-4
- https://github.com/gitleaks/gitleaks
- https://github.com/Yelp/detect-secrets
- https://genai.owasp.org/llmrisk/llm01-prompt-injection/
- https://genai.owasp.org/llmrisk/llm022025-sensitive-information-disclosure/
- https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts
- https://developer.chrome.com/docs/extensions/develop/concepts/declare-permissions
- https://developer.mozilla.org/en-US/docs/Web/API/Element/attachShadow
- https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html
- https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html
- https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured
- https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html
- https://www.w3.org/WAI/ARIA/apg/patterns/combobox/
- https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/

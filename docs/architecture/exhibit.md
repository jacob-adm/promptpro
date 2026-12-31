# PromptPro, screen by screen

A tour of how PromptPro is built and what is proven about it. Every figure and image here comes from another page in this folder or from the code. `tests/unit/architectureMap.test.ts` recomputes each one and fails if this page drifts from its source.

## At a glance

| Measure | Figure | Source |
| --- | --- | --- |
| Workflows a person can do | 119: 115 verified by an end-to-end test, 4 checked by hand | [workflows](../workflows.md) |
| Backend commands | 96 registered, 16 with no caller in the loaded interface | [commands](commands.md) |
| Browser extension | 18 actions in the background worker, 13 requests the helper answers | [extension](extension.md) |
| Screens under pixel comparison | 64 | [visual baselines](visual.md) |
| Visual audit findings | 17: 1 High, 4 Medium, 9 Low, 3 notes | [audit](audit.md) |
| Claims PromptPro makes about itself | 55: 35 verified, 16 partial, 0 unproven, 4 false | [claims ledger](claims.md) |

## How the parts connect

Each arrow is labelled with the workflow whose end-to-end test drives it.

```mermaid
flowchart LR
  Copy["You copy text or an image"] -- "W-20, W-25" --> Inbox["Inbox<br/>(capture.rs)"]
  Inbox -- "W-24" --> Prompts["Prompt library<br/>(db.rs)"]
  Editor["Prompt editor"] -- "W-01, W-02" --> Prompts
  Prompts -- "W-08, W-09" --> Resolver["Template resolver<br/>(resolver.rs)"]
  Prompts -- "W-51" --> Deck["Command Deck"]
  Add["Text you add to the queue"] -- "W-30" --> Queue["Clip queue"]
  Queue -- "W-30: Copy next clip" --> Clip["Clipboard"]
  Queue -- "W-142, W-143: [POPCLIP]" --> Filled["A filled prompt"]
  Files["Files given with --clip"] -- "W-144" --> Filled
  Panel["Extension side panel"] -- "W-90" --> Host["promptpro-host<br/>(stdio JSON)"]
  Host -- "W-90" --> DB[("promptpro.db")]
  Prompts --> DB
  DB -- "W-92: shown in the open app" --> Prompts
  Start["PromptPro starts"] -- "W-91" --> Reg["Helper registered for<br/>Chrome, Chromium, Brave, Edge"]
```

Not drawn: inserting a prompt into another app by simulated keys (W-52) is checked by hand only.

## The screens

One capture per surface, from the real, built app (Linux, 1280 × 800 or 390 × 844). The full set, in both themes and empty and filled, is in [visual baselines](visual.md). Findings are the audit findings that cite a screen of that surface or were measured on one. "(manual)" marks a workflow checked by hand.

| Surface | Screen | Workflows | Findings |
| --- | --- | --- | --- |
| `page-prompts`, `editor-new`, `editor-live-preview` | <img src="../../tests/e2e-app/visual/editor-live-preview--filled--dark.png" width="360" alt="Prompts page with the editor and Live Preview"> | W-01, W-02, W-03, W-04, W-05, W-06, W-07, W-08, W-09, W-10, W-11, W-12 (manual), W-115, W-129, W-131, W-132 | A-02, A-05, A-10 |
| `page-inbox` | <img src="../../tests/e2e-app/visual/page-inbox--filled--dark.png" width="360" alt="Inbox with captured items"> | W-20, W-21, W-22, W-23, W-24, W-25, W-98, W-99 | A-12 |
| `page-clip-queue` | <img src="../../tests/e2e-app/visual/page-clip-queue--filled--dark.png" width="360" alt="Clip queue with three clips"> | W-30, W-31, W-32, W-33, W-34, W-35, W-36, W-37, W-118, W-145, W-147, W-142, W-143, W-150 | A-01, A-02, A-06 |
| `palette` | <img src="../../tests/e2e-app/visual/palette--filled--dark.png" width="360" alt="Command palette"> | W-54 | A-06, A-07 |
| `deck` | <img src="../../tests/e2e-app/visual/deck--filled--dark.png" width="360" alt="Command Deck window"> | W-50, W-51, W-52 (manual), W-53, W-111, W-112, W-114, W-121 | A-03 |
| `page-text-inspector` | <img src="../../tests/e2e-app/visual/page-text-inspector--filled--dark.png" width="360" alt="Text inspector"> | W-40, W-41, W-42, W-119 | A-02 |
| `page-libraries` | <img src="../../tests/e2e-app/visual/page-libraries--filled--dark.png" width="360" alt="Libraries"> | W-70, W-71 | none |
| `page-a-b-testing` | <img src="../../tests/e2e-app/visual/page-a-b-testing--filled--dark.png" width="360" alt="A/B testing"> | W-75, W-139 | none |
| `page-settings` | <img src="../../tests/e2e-app/visual/page-settings--filled--dark.png" width="360" alt="Settings"> | W-60, W-61, W-62, W-63, W-64, W-123, W-130, W-146 | A-02, A-09 |
| `page-privacy` | <img src="../../tests/e2e-app/visual/page-privacy--filled--dark.png" width="360" alt="Privacy"> | none | A-02 |
| `phone-menu`, `phone-prompts`, `phone-inbox`, `phone-clip-queue`, `phone-settings`, `phone-text-inspector`, `phone-libraries`, `phone-a-b-testing`, `phone-privacy` | <img src="../../tests/e2e-app/visual/phone-prompts--filled--dark.png" width="180" alt="Prompts at phone width"> | W-86 | A-01, A-11, A-13 |

The Privacy page has no workflow of its own: its secret check uses the same store as the text inspector's warning (`src/state/securityStore.ts`, W-42), but nothing drives the page itself.

### Workflows with no captured screen

| Workflow | What a person sees instead |
| --- | --- |
| W-80, W-83 | The main window opening, or coming back on a second launch |
| W-81, W-82 | Launcher actions that open a blank prompt or pause capture |
| W-84 (manual) | The tray menu |
| W-85 | The macOS Dock menu |
| W-148 | The macOS Services menu of another app, such as Terminal or iTerm2 |
| W-149 | Terminator's right-click menu (Linux) |
| W-100, W-153 | Dragging the Command Deck and clicking away from it, and opening it from another screen (macOS) |
| W-152 | PromptPro running with its main window closed (macOS) |
| W-90, W-91, W-92, W-93, W-94, W-95, W-96, W-97, W-101, W-102, W-103, W-104, W-105, W-106, W-151, W-107 (manual), W-108, W-154, W-109, W-110, W-113, W-116, W-117, W-120, W-122, W-124, W-140, W-141 | The browser extension and its helper; the side panel is not captured |
| W-125, W-126, W-127, W-128, W-133, W-134, W-135, W-136, W-137, W-138, W-144, W-157, W-158, W-159, W-160, W-161 | The command line program, in a terminal or an MCP client; see the [manual](../manual/command-line.md) |

### Findings not tied to one screen

A-04 (names, labels and target size: fixed, and now checked on every captured screen), A-08 (internal jargon across several screens), A-14 (every Tauri API open to the webview), A-15 (`--accent-primary` nearly unused), A-16 ("Unknown app" on Linux) and A-17 (secondary and muted text drew in the heading colour, on every screen). See the [audit](audit.md).

## How each kind of evidence is made

| Evidence | How it is produced | What it proves |
| --- | --- | --- |
| Unit tests | `npm test` (Vitest) and `cargo test` | Components, the template resolver, file sync, backups, message framing |
| End-to-end tests, Linux | `ci/e2e/run.sh`: the built app in Docker under Xvfb, driven through WebDriver with an empty home folder | Each `verified` workflow, through the real interface, backend and database |
| End-to-end tests, macOS | `ci/macos/run.sh`: the built `PromptPro.app`, driven through accessibility | The Dock menu, focus refresh, helper registration and the extension round trip |
| Visual baselines | The 64 captures, compared pixel by pixel on every Linux run | That no screen changes without an approved new image |
| Visual audit | Measurements taken from the live page at capture time, and a full-resolution review | Contrast, names, target sizes, wording and consistency |
| Claims ledger | Each statement rated against the evidence above | What the README, release notes, website and app may say |
| Guard tests | `architectureMap.test.ts`, `workflowInventory.test.ts`, `userManual.test.ts` | That these pages, the workflow list and the manual match the code |

## What is not proven

- Checked by hand only: 4 workflows, W-12, W-52, W-84 and W-107. Each is on the [release checklist](../RELEASE_CHECKLIST.md).
- Of the 55 claims, 0 are unproven and 4 false; each is listed with its correction in the [claims ledger](claims.md).
- 16 backend commands have no caller in the interface ([commands](commands.md)).
- All 18 of the extension's 18 actions are driven by a test ([extension](extension.md)), 15 of them on macOS.
- All captures are from Linux. Dialogs, the tray, the Dock menu, the extension side panel, hover, focus and loading states, and content below the first screen are not captured ([audit coverage gaps](audit.md#coverage-gaps)).

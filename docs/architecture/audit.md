# Visual audit

This audit covers the screens in [visual baselines](visual.md), captured from the real app by `ci/e2e/run.sh`. Every finding names the screens and evidence it rests on. Findings that need a code change were fixed later; none are fixed in the change that added this page.

## Method

Two sources, both from the same run of the real, built app (Linux, WebKitGTK, 1280 × 800 and 390 × 844):

1. **Measured facts.** Next to each capture, `tests/e2e-app/visual.e2e.mjs` records what the live page reports: text whose contrast is below WCAG 2.1 AA (4.5:1, or 3:1 for large text), controls with no accessible name, inputs named only by a placeholder, controls smaller than 24 × 24 px, and anything sticking out sideways. The combined results are in [`audit-measurements.json`](audit-measurements.json), written by `node tests/e2e-app/merge-audit.mjs $E2E_ARTIFACTS/visual`; each contrast entry includes the measured text and background colours.
2. **Review at full resolution.** Each capture was read at full size for what a measurement cannot judge: wording, consistency between screens, and whether a screen agrees with the behaviour its workflow test proves.

Limits of the measurements:

- Contrast uses the nearest solid background. Text over a gradient or image is not measured (one element per screen, the logo).
- Disabled controls are measured but WCAG does not require contrast for them; they are noted, not counted as failures.
- Accessible names follow the main ARIA rules (`aria-label`, `aria-labelledby`, `<label>`, text, `title`), not the full algorithm.
- Content inside a closed `<details>` counts as hidden. A first run counted it as visible, which reported 4 false "unnamed" buttons; the check was corrected and the audit re-run.
- Only the first screen of each page is captured. Content below 800 px is not audited (see [coverage gaps](#coverage-gaps)).

## Summary

| ID | Finding | Severity | Status |
| --- | --- | --- | --- |
| A-01 | Clip queue labels the newest clip "Next to paste" while "Oldest first" is selected | High | Fixed |
| A-02 | Light theme: 66 texts below AA contrast, including the secret warning | Medium | Fixed |
| A-03 | The Command Deck keeps the theme it opened with | Medium | Fixed |
| A-04 | 3 unnamed controls, 6 placeholder-only inputs, 19 small targets | Medium | Fixed |
| A-05 | Editor counts a variable that its playground says is not there | Low | Fixed |
| A-06 | Clip queue numbering mixes 0-based and 1-based | Low | Fixed |
| A-07 | Palette rows show an empty field between separators | Low | Fixed |
| A-08 | Internal jargon in labels | Low | Fixed |
| A-09 | Settings drop-downs ignore the dark theme | Low | Fixed |
| A-10 | Prompts: category chips and search placeholder clipped at 1280 px | Low | Fixed |
| A-11 | Phone Prompts page scrolls inside a scroll | Low | Fixed |
| A-12 | Inbox: one button shows both the state and the action | Low | Fixed |
| A-13 | Un-starring a pin removes the pin | Design note | Fixed |
| A-14 | Every Tauri API is open to the app's webview | Medium (security) | Fixed |
| A-15 | `--accent-primary` only colours a hover border | Info | |
| A-16 | Inbox source shows "Unknown app" on Linux | Info | |
| A-17 | Secondary and muted text drew in the same colour as headings | Low | Fixed |

Severity: **High** misleads a person about what the app will do; **Medium** fails an accessibility standard, a stated setting, or a security boundary; **Low** is wording, consistency or polish.

## Findings

### A-01 Clip queue: "Next to paste" contradicts "Oldest first" (High)

Three clips were added in order: `npm test`, `npm run build`, `git tag v1.0.0`. With **Oldest first** highlighted, the list labels `git tag v1.0.0`, the newest, as **0 Next to paste**, and the header says "The first clip is the next one pasted". W-30 proves that after clicking **Oldest first**, **Copy next clip** returns the oldest clip. So either the label is wrong, or the highlighted mode is not the active one. Which of the two needs a check in the app.

**Fixed.** The label was wrong. New clips go to the front of the queue, so with Oldest first the clip pasted next is the last in the list, but the list always labelled the first row. Paste order and the label now come from one function (`pastePosition` in `src/state/securityStore.ts`), the header names the row for the selected mode, and W-30 and W-31 check that the labelled clip is the one **Copy next clip** gives. The captures below are from after the fix.

Screens: `page-clip-queue--filled--dark`, `page-clip-queue--filled--light`, `phone-clip-queue--filled--dark`.

![Clip queue with Oldest first selected and the newest clip labelled Next to paste](../../tests/e2e-app/visual/page-clip-queue--filled--dark.png)

### A-02 Light theme contrast (Medium)

66 distinct texts in the light theme are below AA. In the dark theme, 4 elements are (a count badge, a key hint, a "#0" label and the "Copy Preview" link, between 2.72:1 and 4.19:1), plus the disabled "Add rule" button at 4.47:1, which AA does not require. Light-theme failures by screen: palette 34, clip queue 16, text inspector 8, editor 9, privacy 6, settings 3, prompts 3, inbox 2, libraries 1, A/B testing 1. The colours look tuned for the dark background (pale green, red, indigo and amber text on pale tints of the same colour).

Before the fix, the worst ten:

| Text | Contrast | Needed | Screen |
| --- | --- | --- | --- |
| [PINNEDITEM=n] | 1.38:1 | 4.5:1 | `page-clip-queue--empty--light` |
| 0 Pinned | 1.48:1 | 4.5:1 | `page-clip-queue--empty--light` |
| Add clipboard | 1.54:1 | 4.5:1 | `page-clip-queue--empty--light` |
| This text looks like it contains a secret | 1.59:1 | 4.5:1 | `page-text-inspector--filled--light` |
| Not encrypted by PromptPro | 1.67:1 | 4.5:1 | `page-privacy--empty--light` |
| Add to queue | 1.68:1 | 4.5:1 | `page-text-inspector--empty--light` |
| Matched: Bearer eyJhbGci... | 1.89:1 | 4.5:1 | `page-privacy--empty--light` |
| [POPCLIP] | 1.91:1 | 4.5:1 | `page-clip-queue--empty--light` |
| {{popclip}} | 1.91:1 | 4.5:1 | `page-clip-queue--empty--light` |
| + [CLIPBOARDFIND] | 2.19:1 | 4.5:1 | `editor-new--filled--light` |

Two of these are the app's own safety messages: the secret warning and "Not encrypted by PromptPro".

**Fixed.** There were two causes.

1. The coloured text classes (`text-emerald-400`, `text-rose-300` and so on) are pale shades chosen for the dark background, and the light theme used them unchanged. In the light theme each is now drawn in a dark shade of the same hue (`src/index.css`), at least 4.5:1 on the light surfaces and on 25% tints of that hue. `tests/unit/lightContrast.test.ts` fails if a pale coloured text class is used without a light-theme colour, or if one falls below 4.5:1.
2. Tailwind writes no rule at all for an opacity modifier on a colour defined as a plain CSS variable, such as `bg-surface-elevated/95` (21 uses). The palette panel therefore had no background, and the darkened page showed through it: that was 34 of the light failures. The theme colours are now defined with `color-mix()`, so every modifier works. The same change turns the dividers in the clip queue, which had drawn as bright lines in the dark theme, back into faint ones.

White text on the palette's selected row and on the Live Preview tab's count badge now sits on a lighter overlay, and "Copy Preview" uses a lighter indigo in the dark theme. After the fix, the only text below AA in either theme is the disabled "Add rule" button (4.47:1), which AA does not require. The captures here and the measurements are from after the fix.

![Clip queue in the light theme](../../tests/e2e-app/visual/page-clip-queue--filled--light.png)

### A-03 The Command Deck keeps the theme it opened with (Medium)

**Corrected.** This finding first said the Deck ignores the theme and is always light, captured while the app was set to dark. Both parts were wrong: every window loads the theme setting, and the Deck capture was taken after the previous test had switched the app to light.

What is true: the Deck window is created the first time it opens and is then hidden and shown again. It read the theme only when created, so a theme chosen later in the main window did not reach it until PromptPro restarted. A test that sets dark, opens the Deck, sets light and opens it again timed out waiting for the light theme.

**Fixed.** Each window re-reads the saved theme when another window changes it (the `storage` event) and when it is shown or focused (`src/state/themeStore.ts`). The Deck is now captured in both themes, the second time after the theme changed while it existed. Screens: `deck--filled--dark`, `deck--filled--light`.

### A-04 Names, labels and target size (Medium)

- **No accessible name:** the "Test [SELECTION]" and "Test [CLIPBOARD]" inputs in Live Preview (their visible labels are not tied to them), and the "Text to check" box on Privacy.
- **Named only by a placeholder:** the prompt search, "New workspace context...", the clip queue's "Type or paste text…" and "Search clips...", the inspector's text box, and the palette's input.
- **Smaller than 24 × 24 px:** 19 controls, for example the clip row buttons (22 × 22), "Select for batch surgery" (16 × 16) and "Copy Preview" (97 × 16). WCAG 2.2 allows smaller targets with enough spacing, which was not measured.

Full lists: [`audit-measurements.json`](audit-measurements.json).

**Fixed.** Every input has a name: the Live Preview and Privacy boxes are tied to their visible labels, and the search boxes, the new-context field, the clip box, the inspector and the palette have an `aria-label`. Every button-like control is at least 24 × 24 px. The visual suite now fails a screen that has an unnamed control, an input named only by its placeholder, or a target under 24 px whose 24 px circle overlaps another target (WCAG 2.2, 2.5.8); it was checked against the old code (all 3 unnamed and 6 placeholder-only inputs found) and against small buttons pushed together.

### A-05 Variable count disagrees with itself (Low)

For "Explain this error message…", the prompt card shows **1 var** and Live Preview lists **Detected execution behaviors (1): {{clipboard}}**, while the playground above says "No dynamic variables detected in this template yet". Screen: `editor-live-preview--filled--dark`.

**Fixed.** The card now counts variables with the same resolver as the playground, so `{{clipboard}}`, which the app fills in, is not counted, and a variable used twice counts once.

### A-06 Mixed numbering in the clip queue (Low)

Badges count from 0 and labels from 1: "0 Next to paste", "1 Position 2", "2 Position 3". The palette uses the 0-based numbers for clips ("#0", "Press [1] to copy"). Screens: `page-clip-queue--filled--dark`, `palette--filled--dark`.

**Fixed.** Badges and the palette count clips from 1: the palette reads "Clip 1 in the queue • Press 1 to copy" with badge "#1". The "Next to paste" and "Position" labels give the paste order, which depends on the order setting.

### A-07 Empty field in palette rows (Low)

Prompt rows read "Code review • • Click to edit": a field between the two separators is empty for every prompt. Screens: `palette--filled--dark`, `palette--filled--light`.

**Fixed.** Empty fields are left out, so a prompt with no tags reads "Code review • Click to edit".

### A-08 Internal jargon (Low)

Labels written for developers rather than users: "Cybernetic Deck HUD" (palette footer), "Prompt Studio Editor", "Resolved prompt output (what gets injected)", "Detected execution behaviors", "Active Sequence Queue", and accessible names such as "Select for batch surgery" and "Append to Scratchpad assembly".

**Fixed.** The labels now read "Command palette", "Edit prompt", "What will be pasted", "Special tokens", "Variables", "Try your variables", "Queue", "Select clip", "Add to the scratchpad" and "Merge N selected clips"; a merged clip's source reads "Merged clips". `tests/unit/plainLanguage.test.ts` fails if any of the old phrases returns.

### A-09 Settings drop-downs ignore the dark theme (Low)

The context and insert-method selects under **Switch by app** keep a grey native look in the dark theme. Screen: `page-settings--filled--dark`.

**Fixed.** Drop-downs no longer use the platform's native look: they draw with the theme's colours and their own arrow, and their options use the theme's surface and text colours.

### A-10 Clipped controls on Prompts (Low)

At 1280 px the category chips overflow their column (the last chip shows as "P") and the search placeholder is cut ("Search prompts, categori"). Screens: `page-prompts--filled--dark`, `editor-live-preview--filled--dark`.

**Fixed.** The category chips wrap onto a second line instead of scrolling sideways, and the search placeholder is "Search prompts (/)", which fits.

### A-11 Scroll inside a scroll on a phone (Low)

At phone width the prompt list is a box about two and a half cards tall with its own scroll bar, above an editor that is always open. Screen: `phone-prompts--filled--dark`.

**Fixed.** At phone width the prompt list is part of the page and scrolls with it; the list has its own scroll only on wide screens, where it sits beside the editor.

### A-12 One button for state and action (Low)

The Inbox shows "Capturing — pause" as one control. It reads as both what is happening and what pressing it does. Screen: `page-inbox--filled--dark`.

**Fixed.** The Inbox shows the state as text ("Capturing" or "Capture paused") and a separate button that says what it does ("Pause capture" or "Resume capture").

### A-13 Un-starring a pin removes the pin (design note)

`src-tauri/src/workspace.rs` defines a pin as a favourite prompt in the "Pinned" category, so pins show a filled star in the prompt list and the Deck, and un-starring one unpins it. Nothing on screen says so. Screen: `phone-prompts--filled--dark`.

**Fixed.** The star on a pinned prompt is labelled "Remove favorite and unpin".

### A-14 Every Tauri API is open to the webview (Medium, security)

`src-tauri/tauri.conf.json` sets the allowlist to `"all": true`, and `Cargo.toml` enables `api-all`. Any script running in the app window can call every Tauri API, including shell, filesystem and HTTP, though the app uses few of them. This is the boundary that limits what injected script could do.

**Fixed.** The allowlist now opens only what the interface uses: the dialog API's `open` and `save` (choosing folders and files) and `confirm`, which Tauri uses for `window.confirm`. `Cargo.toml` enables only the matching features, plus three that are not exposed to the window and that the Rust side needs: the global shortcut, notifications and clipboard support. Without the last, the Command Deck's Alt+Enter copy was lost on Linux once the Deck hid (W-51 failed in 3 of 3 runs and passed with it); the exact mechanism was not traced. Dropping `api-all` also removed 62 crates, the HTTP client among them. `tests/unit/tauriAllowlist.test.ts` fails if the allowlist opens anything the interface does not import or call, or if a broader cargo feature returns. PromptPro's own commands are not governed by the allowlist and are unchanged.

A first attempt opened only `open` and `save`, and the end-to-end tests caught it: every confirmation (delete a prompt, clear the clip queue) stopped opening, because Tauri replaces `window.confirm` with a native dialog that needs the dialog API.

The window also had no content security policy (`"csp": null`). It now has one: scripts, fonts, connections and everything else come only from the app itself; captured pictures may also be `data:` URLs; and inline styles are allowed because the toast library adds a `<style>` element at runtime. Tauri hashes the inline theme script in `index.html` into `script-src` at build time. `tests/unit/contentSecurityPolicy.test.ts` fails if the policy is removed or any directive widened, and `tests/e2e-app/security.e2e.mjs` injects an inline script and calls `new Function` in the running app: both are blocked. With the policy removed, that check fails.

### A-15 `--accent-primary` is nearly unused (info)

The variable colours only a card's border on hover. The indigo people see comes from Tailwind's `primary` colours. Changing the variable changes no captured screen.

### A-16 "Unknown app" on Linux (info)

Inbox items captured in the Linux test environment show "Unknown app" as their source. On macOS the source app was named in the real-app recordings for the website.

### A-17 Secondary and muted text drew in the same colour as headings (Low)

Found while fixing A-02: `text-primary`, `text-secondary` and `text-muted` (about 340 uses) produced no CSS, because `tailwind.config.js` defined no such text colours. All three drew in the body colour, so descriptions, hints and labels looked like headings, and the `--text-secondary` and `--text-muted` colours were never used. The contrast measurements could not see this: the text was the body colour, which passes.

**Fixed.** The three classes now come from the `--text-*` colours. Muted text was changed to meet 4.5:1 on every surface: `#5b6474` in the light theme (`#94a3b8` was 2.6:1) and `#8391a7` in the dark theme (`#64748b` was 3.4:1). `tests/unit/lightContrast.test.ts` checks the classes are defined and the three colours meet 4.5:1 in both themes. Every capture changed.

## Coverage gaps

Not audited:

- Content below the first 800 px of long pages (Settings, Clip queue, Prompts).
- Native dialogs, the tray menu, the macOS Dock menu and the browser extension's side panel.
- Hover, focus, loading and error states.
- macOS and Linux rendering differences: all captures are from Linux.

## Corrections

An earlier review of a scaled-down contact sheet reported that the command palette is dark in the light theme. At full resolution it is light with a translucent backdrop; that finding was withdrawn.

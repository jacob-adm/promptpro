# Visual baselines

`tests/e2e-app/visual.e2e.mjs` captures every screen of the real, built app and compares it, pixel by pixel, with an approved image in `tests/e2e-app/visual/`. It runs with the other end-to-end tests in `ci/e2e/run.sh`: the app is built in Docker, started under a virtual display with an empty home folder, and filled with sample data through the same backend commands its screens use.

`tests/unit/architectureMap.test.ts` checks that the table below lists exactly the images in `tests/e2e-app/visual/`.

## What is captured

64 screens. "Empty" is a first run; "filled" has four prompts (one a favourite), a pin, two captured Inbox items, a library, an experiment, a Scratchpad note, three clips in the queue and text in the inspector.

| Surface | Captures |
| --- | --- |
| `page-prompts` | empty--dark, empty--light, filled--dark, filled--light |
| `page-inbox` | empty--dark, empty--light, filled--dark, filled--light |
| `page-clip-queue` | empty--dark, empty--light, filled--dark, filled--light, filled-full--dark, filled-full--light |
| `page-settings` | empty--dark, empty--light, filled--dark, filled--light, filled-full--dark, filled-full--light, focus--dark |
| `page-text-inspector` | empty--dark, empty--light, filled--dark, filled--light, filled-full--dark, filled-full--light |
| `page-libraries` | empty--dark, empty--light, filled--dark, filled--light |
| `page-a-b-testing` | empty--dark, empty--light, filled--dark, filled--light |
| `page-privacy` | empty--dark, empty--light, filled--dark, filled--light, filled-full--dark, filled-full--light |
| `editor-new` | filled--dark, filled--light |
| `editor-live-preview` | filled--dark, filled--light |
| `palette` | filled--dark, filled--light |
| `deck` | filled--dark, filled--light |
| `phone-menu` | filled--dark |
| `phone-prompts` | filled--dark, filled-full--dark |
| `phone-inbox` | filled--dark |
| `phone-clip-queue` | filled--dark, filled-full--dark |
| `phone-settings` | filled--dark, filled-full--dark |
| `phone-text-inspector` | filled--dark, filled-full--dark |
| `phone-libraries` | filled--dark |
| `phone-a-b-testing` | filled--dark, filled-full--dark |
| `phone-privacy` | filled--dark, filled-full--dark |

The Deck's light capture is taken after the theme changes while the Deck window exists, so it also checks that the Deck follows a theme chosen in the main window. Desktop captures are 1280 × 800; phone captures are 390 × 844.

A page taller than the window is also captured in full (`filled-full`): the window is grown to the page's height, captured, and put back. The test decides which pages need it from their height, and fails if a page that has a full-page baseline now fits the window, so the baseline is removed when it is no longer needed. `page-settings--focus--dark` shows the focus ring a keyboard user sees on the first button.

Not captured, and checked by hand instead:

| State | Why it is not captured |
| --- | --- |
| Native dialogs (file pickers, confirmations) | The operating system draws them outside the app's web view, so a web view screenshot cannot see them. |
| Tray menu and macOS Dock menu | Also drawn by the operating system. The Dock menu's items are checked by W-85 on macOS. |
| Extension side panel | It runs in the browser, not the app; the extension's own tests drive it. |
| Hover | WebKitGTK's driver cannot move the pointer without a window manager, and `:hover` needs a real pointer. |
| Loading ("Loading picture…") | Shown only until the backend answers, a few milliseconds; a capture would race it. |

## Making captures repeatable

Before each capture the test turns off animations and transitions, hides toasts and the text cursor, removes focus (except in the palette and the Deck, whose search box keeps it), and replaces each number in dates, times and "n minutes ago" with zeros, at least two (so 3:05 PM and 12:05 AM both read 00:00 AM and take the same width), and PM with AM. The replacement stays in force until the capture is taken, so text that re-renders in between (the Inbox refreshes when the backend reports a change) is masked again; once it was not, and an Inbox capture failed on its real times. Without this the Inbox captures depended on the time of day. Two runs of the same build then produce the same image, except for one known effect: WebKitGTK smooths the edges of SVG icons slightly differently from run to run. The sample data is written one second apart, because PromptPro's timestamps have one-second resolution and the Command Deck and lists sort by them: items written in the same second can swap places between runs. Measured across all 48 screens in two identical runs, at most 298 pixels of a screen changed by more than 32 (out of 255, in the largest colour channel), and none by more than 128. A later run changed 3 isolated pixels on the edges of the thin white close icon in the dark clip queue by up to 179, so the strong rule allows a few such pixels.

## When a capture fails

A capture fails when either rule is broken:

| Rule | Limit | What it catches |
| --- | --- | --- |
| Strong | at most 8 pixels may change by more than 144 | Text that changes, appears, disappears or moves: one changed word moves hundreds of pixels this much. |
| Mild | at most 0.2% of pixels may change by more than 32 | Colour, spacing and size changes across a region. |

Both rules were checked against deliberate changes on a throwaway branch:

- **Renaming one heading** ("A/B Testing" to "A/B Tests") failed every capture that shows it, with 224 to 283 strongly changed pixels each.
- **Recolouring Tailwind's `primary-600`** (`#4f46e5` to `#7c3aed`, a change of about 45) failed 22 further captures through the mild rule alone, with 5,257 to 15,041 changed pixels each.
- **Changing `--accent-primary`** failed nothing, because that variable only colours a card's border on hover, which no capture shows.

A failure saves the new image and a diff (changed pixels in red) to `$E2E_ARTIFACTS/visual`.

## Approving a change

```bash
E2E_UPDATE_VISUAL=1 E2E_ARTIFACTS=/tmp/e2e ci/e2e/run.sh   # writes new images instead of comparing
cp /tmp/e2e/visual/*.png tests/e2e-app/visual/             # review the images, then commit them
```

New baselines must come from `ci/e2e/run.sh`. Captures from another machine render fonts differently and will not match.

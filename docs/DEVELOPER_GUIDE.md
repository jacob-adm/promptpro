# PromptPro Developer Guide

This guide covers how the repository is laid out, how to run and test PromptPro, and what a change needs before it merges.

## Stack

| Part | Technology |
| --- | --- |
| Desktop shell | Tauri 1.x (Rust) |
| Interface | React 18, TypeScript, Vite, Tailwind CSS |
| Storage | SQLite through `rusqlite` |
| Browser extension | Chrome Manifest V3 |
| Extension link | `promptpro-host`, a native messaging helper (length-prefixed JSON over stdio) |
| Tests | Vitest, Rust `cargo test`, and end-to-end tests that drive the built app |

## Layout

```
src/                  React interface
  pages/              one file per screen (Prompts, Inbox, Clip queue, Settings, ...)
  components/         shared components (prompt editor, command palette, libraries, experiments)
  deck/               the Command Deck window
  state/              Zustand stores
  utils/              template resolver, text transforms, clipboard helpers
src-tauri/src/        Rust backend
  db.rs               SQLite schema and queries
  capture.rs          clipboard capture for the Inbox
  native_host.rs      the extension helper protocol
  deck.rs, dock.rs, tray.rs, window.rs   windows, Dock menu and tray
  live.rs             shows prompts changed by the command line, an agent or the extension while the app is open
  services.rs         the macOS Services menu item Save Selection as Prompt
  terminator.rs       writes the Terminator plugin (src-tauri/terminator/promptpro.py)
  bin/                the promptpro-host binary
chrome-extension/     the browser extension (side panel, background worker, content script)
tests/unit/           Vitest tests, including the documentation guards
tests/e2e-app/        end-to-end workflows against the real app
tests/macos/          macOS-only checks (Dock menu, window, extension link)
ci/                   Docker and macOS runners for the checks below
docs/                 manual, workflow inventory, design notes
```

## Set up

Requirements: Node.js 20+, Rust (stable), and the [Tauri v1 system dependencies](https://tauri.app/v1/guides/getting-started/prerequisites) for your platform.

```bash
git clone https://github.com/jacob-adm/promptpro.git
cd promptpro
npm ci
npm run tauri dev
```

To build release bundles, run `npm run build:macos` on a Mac or `npm run build:linux` on Linux. On a Mac, use `npm run build:macos` rather than `npm run tauri build`. Building the disk image runs a Finder step that lays out its window, and that step copies the new `PromptPro.app` over the one in `/Applications`. The script sets `CI=true`, which skips it; the disk image keeps the app and the Applications link, with Finder's default layout. These bundles are signed ad hoc; files for a release come from `ci/macos/release.sh`, which signs them with a Developer ID and has them notarized.

To use the extension against a development build, load `chrome-extension/` as an unpacked extension in `chrome://extensions` (Developer mode). The app registers the helper for Chrome, Chromium, Brave and Edge each time it starts.

## Checks

| Command | What it runs |
| --- | --- |
| `npm run lint` | ESLint, with zero warnings allowed |
| `npx tsc --noEmit` | TypeScript type check |
| `npm test` | Vitest unit and integration tests |
| `cd src-tauri && cargo test` | Rust tests (backend and helper) |
| `npm audit --audit-level=high` and `cd src-tauri && cargo audit` | Known advisories: a high or critical one in any npm package, development tools included, or any RustSec vulnerability, fails the check (`brew install cargo-audit`) |
| `ci/linux/run.sh` | the Linux build and the checks above, in Docker, then installs the built `.deb` on a clean Ubuntu and starts it (waits while another Linux or end-to-end run is going) |
| `ci/macos/release.sh <out-dir>` | builds the macOS release files (disk image, app zip, helper) from a committed revision, signs them with a Developer ID, has Apple notarize them, checks each with Gatekeeper and prints their SHA-256 sums; needs the certificate and the notary key named in its header |
| `ci/linux/release.sh <out-dir>` | builds the Linux release files (`.deb` and AppImage, x86_64) from a committed revision in Docker, starts each on a clean Ubuntu, and prints their SHA-256 sums |
| `ci/e2e/run.sh` | the end-to-end workflows in `tests/e2e-app`, in Docker, including the visual baselines ([how to approve a visual change](architecture/visual.md#approving-a-change)); waits while another Linux or end-to-end run is going |
| `ci/macos/run.sh` | builds `PromptPro.app` and runs `tests/macos` (needs a Mac with Accessibility permission for the terminal; a second run waits for the first) |
| `ci/windows/run.sh` | compiles the app, the helper and the Rust tests for Windows (`x86_64-pc-windows-msvc`, with cargo-xwin) in Docker, then runs those tests under Wine in a `linux/amd64` container; the first run downloads the Microsoft C runtime and Windows SDK. The build runs with at most four cargo jobs under a 6 GB memory limit and the Wine tests under 2 GB, so a run that runs out stops only itself. Nothing runs on Windows and the app is not started |

The three `ci/` scripts test a committed revision (`git archive`), and keep cargo's build output between runs (Docker volumes, or a cache folder on the Mac). They extract the files with the current time, so cargo always rebuilds the app from the revision being tested, and each fails with "the app was not rebuilt from this revision" if the app binary, or the library that holds the backend, is not newer than the start of its build. (The binary alone is not enough: it is relinked on every run because the frontend is rebuilt, while an unchanged-looking library would be reused.) Two runs that share a build folder must still not run at the same time. The Linux and end-to-end scripts share one Docker volume for that build output, so they take one lock (`ci/lock.sh`) and run one at a time; otherwise a run could test the app another run had just built. The macOS script has its own lock.

Cargo never trims that build output, and it grows with every revision built. While it holds its lock, each gate measures its own cache (`promptpro-ci-target`, `promptpro-ci-windows-target`, or `~/Library/Caches/promptpro-ci-macos-target`) and removes it when it is larger than `PROMPTPRO_CI_CACHE_MB` megabytes (default 20480), saying how large it was; that run then builds from scratch.

### Known library alerts

GitHub lists two alerts for `src-tauri/Cargo.lock`, and `cargo audit` prints both as warnings. Neither library can be updated while the app is on Tauri 1, whose last version (1.8.3) needs the old ones. Checked on 23 December 2026, neither fault can be reached in PromptPro:

| Library | Fault | Why it is not reached |
| --- | --- | --- |
| `glib` 0.15.12 (fixed in 0.20.0) | [Reading a list of strings with `VariantStrIter` can crash](https://github.com/advisories/GHSA-wrw7-89jp-8q8g) | Nothing outside `glib` names that iterator or the function that returns it, in PromptPro or in any locked crate. `glib` is part of the Linux build only. |
| `rand` 0.7.3 (fixed in 0.8.6) | [Random numbers drawn inside a custom logger](https://github.com/advisories/GHSA-cq8v-f236-94qc) | It runs only while the app is being built and is not in the app. The fault also needs its `log` feature, which is off. PromptPro's own random numbers come from 0.8.8, which has the fix. |

To check again after a dependency change, run in `src-tauri`:

- `cargo tree --target all -e normal,no-proc-macro -i rand@0.7.3` prints no tree while `rand` 0.7.3 stays out of the app.
- `grep -rlE "VariantStrIter|array_iter_str" src ~/.cargo/registry/src` lists only files of `glib` itself. The registry folder also holds crates of other projects, so check any other name against `Cargo.lock`.

The current Tauri 2 (2.13.1) needs `glib` 0.22, which has the fix. Moving the app to it has not been tried.

## Workflows and documentation guards

[`docs/workflows.md`](workflows.md) lists every user workflow with an ID (`W-01`, `W-02`, ...). A workflow is `verified` only when an end-to-end test drives it in the real app; otherwise it is `manual`, with the reason stated. The [manual](manual/README.md) describes every verified workflow and gives its ID; a statement there without an ID claims no end-to-end test.

Tests in `tests/unit/` keep these honest:

- `workflowInventory.test.ts`: every `verified` row names a test that exists.
- `userManual.test.ts`: the manual cites every verified workflow and no other, every page is linked from the manual's home page and carries the navigation line, and every relative link resolves.
- `honestClaims.test.ts`, `plainLanguage.test.ts`, `noEmoji.test.ts`: the interface source makes no false security claims and uses plain words.
- `debStartsClean.test.ts`: the Linux package asks for the library the app loads at start, and the Linux gate starts the installed package on a clean system.
- `macRelease.test.ts`: the macOS release build refuses to start without a Developer ID and a notary key, and checks every file with Gatekeeper before it prints their sums.
- `linuxRelease.test.ts`: the Linux release build uses the committed revision, starts both files before it prints their sums, and every file that names the version agrees.
- `windowsGate.test.ts`: the Windows gate tests the revision it was given and runs every test binary it built under its memory limits, and the release checklist says it runs under Wine.
- `releaseChecklist.test.ts`: every `manual` workflow is on the [release checklist](RELEASE_CHECKLIST.md), which also lists the gates and the checks in real browsers to run before a release.

When you add or change a feature, add or update its workflow row and its end-to-end test in the same change.

## Making a change

1. Branch from `main`.
2. Keep the change small and focused.
3. Run the checks above; all must pass.
4. Open a pull request against `main` describing what changed and how you verified it.

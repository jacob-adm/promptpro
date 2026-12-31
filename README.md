# PromptPro

[![Release](https://img.shields.io/github/v/release/jacob-adm/promptpro?style=flat-square&color=0F6378&label=release)](https://github.com/jacob-adm/promptpro/releases/latest) [![Platforms](https://img.shields.io/badge/platforms-macOS%20(Apple%20Silicon)%20%7C%20Linux-0F6378?style=flat-square)](docs/manual/install.md) [![Licence](https://img.shields.io/github/license/jacob-adm/promptpro?style=flat-square&color=0F6378&label=licence)](https://github.com/jacob-adm/promptpro#license)

Keep the prompts you reuse in one library on your own computer, and put any of them into the app or web page you are working in with one shortcut.

PromptPro is a desktop app for macOS and Linux, with a browser extension for Chrome, other Chromium browsers and Firefox that reads and writes the same library. Prompts, clipboard history and settings stay in a local database. There is no account, and the app opens no network connection. PromptPro itself sends a prompt to another computer only when you tell its command line to, with `promptpro compare`. A prompt you insert into a web page, give to an agent or keep in a synced folder goes where that page, agent or folder sends it.

Status: 1.1.22. It runs on macOS (Apple Silicon) and Linux (x86_64); there is no Windows or Intel Mac build. The macOS build is signed with a Developer ID and notarized by Apple, and the Linux files have so far been run only in containers. The [release notes](RELEASE_NOTES.md) list what was checked, on what, and every known gap.

![PromptPro: the prompt library, the browser extension side panel and the command palette](docs/images/hero.png)

## See it work

A prompt saved in the browser extension appears in the desktop app's library:

![Saving a prompt in the extension side panel and finding it in the desktop app](docs/images/demo.gif)

| | |
| --- | --- |
| ![Prompt library](docs/images/library.png) **Prompt library** | ![Command palette](docs/images/palette.png) **Command palette (Cmd+K / Ctrl+K)** |
| ![Inbox with captured clipboard items](docs/images/inbox.png) **Clipboard capture** | ![Clip queue](docs/images/queue.png) **Clip queue** |
| ![Text inspector warning about an AWS access key](docs/images/inspector.png) **Text inspector** | ![Extension side panel next to the app](docs/images/extension.png) **Browser extension** |
| ![The Command Deck asking for a prompt's blanks before it inserts it](docs/images/deck-fill.png) **Fill in the blanks** | ![The extension's Blocked sites dialog](docs/images/blocked-sites.png) **Blocked sites in the extension** |

These are captures of PromptPro 1.1.15, its native helper and the extension, run with sample prompts in a Linux container. The first picture and the browser extension picture each combine separate captures.

### For testers: what is wrong on this page?

The extension adds a **PromptPro** tab to the developer tools of Chrome and Firefox. One click lists the likely causes of what you see, with the failed request, the covered button or the missing image, and writes the bug report as a prompt.

![The PromptPro tab in Chrome's developer tools lists a failed payment request, a covered button and a missing image](docs/images/devtools-causes.png)

After a new build, **Check again** says what is fixed and what is still there:

![After a new build, two faults are marked Fixed and one Still there](docs/images/devtools-check-again.png)

Short videos, recorded from the real extension on a demo shop: [find the fault](https://github.com/jacob-adm/promptpro/releases/download/v1.1.15/promptpro-devtools-find-chrome.mp4), [report it](https://github.com/jacob-adm/promptpro/releases/download/v1.1.15/promptpro-devtools-hand-chrome.mp4), [prove it is fixed](https://github.com/jacob-adm/promptpro/releases/download/v1.1.15/promptpro-devtools-prove-chrome.mp4), and the same in Firefox: [find](https://github.com/jacob-adm/promptpro/releases/download/v1.1.15/promptpro-devtools-find-firefox.mp4), [report](https://github.com/jacob-adm/promptpro/releases/download/v1.1.15/promptpro-devtools-hand-firefox.mp4), [prove](https://github.com/jacob-adm/promptpro/releases/download/v1.1.15/promptpro-devtools-prove-firefox.mp4).

## What it does

- **Prompt library.** Create prompts, sort them into categories and contexts, mark favorites, search by text, and keep a version history you can restore from. Prompts can contain placeholders such as `{{clipboard}}`.
- **Clipboard capture.** Text and images you copy land in an Inbox. You can pause capture, restore deleted items from the trash, and turn any item into a prompt.
- **Clip queue.** Line up clips and copy them back out one at a time. Pin clips, clean them up (trim, strip HTML, change case), and keep notes in the Scratchpad.
- **Text inspector.** Count characters, words and estimated tokens, sort and de-duplicate lines, format JSON, encode and decode URLs, and get a warning when text looks like a secret such as an API key.
- **Command Deck and palette.** Find a prompt by typing and copy it; press Cmd+K (macOS) or Ctrl+K (Linux) to run any command, and give prompts their own hotkeys. A prompt with blanks such as `{{topic}}` asks for them first.
- **Command line.** `promptpro-cli` lists, shows and fills your prompts in a terminal or a script, checks text for secrets, and offers the same to AI agents over MCP. In Claude Code and other MCP apps that show prompts as commands, each of your prompts is a slash command, with its blanks as arguments. It can also add, edit, favourite and delete prompts, undo that, and export and import the library. It can [compare two prompts on a real model](docs/manual/command-line.md#compare-two-prompts-on-a-model), local or a paid service with your own key, without showing you which prompt wrote which answer until you have picked. The MCP server only reads, unless you start it with write access. See [Command line](docs/manual/command-line.md#use-it-from-an-agent).
- **Libraries and A/B testing.** Group prompts into libraries, and run experiments that compare prompt variants.
- **Developer tools tab.** On any site, find what is probably wrong on the page, hand it to a model or a ticket as a prompt, and confirm the repair with **Check again**. It uses fixed rules: it calls no AI and sends no request of its own. A listed cause is a lead, not a verdict. See [Developer tools tab](docs/manual/browser-extension.md#developer-tools-tab).
- **Browser extension.** The side panel lists the prompts in your desktop library and saves new ones into it. Save Selection saves nothing from password managers, banks or sign-in sites, and you can add your own sites to that list. PromptPro registers the extension's helper when it starts, so there is no setup step.

## Requirements

- **macOS:** an Apple Silicon Mac. The gates run on macOS 26.
- **Linux:** x86_64. The gates run on Ubuntu 22.04. Skipping clips that a password manager marks private needs `xclip` (X11) or `wl-paste` (Wayland).
- **Browser extension (optional):** Chrome or another Chromium-based browser, or Firefox 128 or later.

## Install

Download the files from the [latest release](https://github.com/jacob-adm/promptpro/releases/latest):

| Platform | File |
| --- | --- |
| macOS (Apple Silicon) | `PromptPro_<version>_aarch64.dmg` |
| Linux (x86_64) | `prompt-pro_<version>_amd64.deb` or `prompt-pro_<version>_amd64.AppImage` |
| Browser extension | `promptpro-extension-<version>.zip` |

- **macOS:** open the `.dmg`, drag PromptPro to Applications and open it. The app is signed with a Developer ID certificate and notarized by Apple, so macOS only asks once whether to open an app downloaded from the internet: choose **Open**.
- **Linux:** `sudo apt install ./prompt-pro_<version>_amd64.deb`, or make the `.AppImage` executable and run it.
- **Extension:** start the desktop app once, which registers the helper the extension talks to. Unzip the extension, open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked** and select the folder. It is not on the Chrome Web Store or addons.mozilla.org yet.

There is no auto-update; install a new version the same way. The manual's [install page](docs/manual/install.md) has the detail, including Firefox.

## Quick start

1. Start PromptPro. On the Prompts page, click **New**, type a prompt and click **Create Prompt**. Write `{{clipboard}}` where the text you last copied should go.
2. In any other app, press **Cmd+Shift+Space** (macOS) or **Ctrl+Shift+Space** (Linux) to open the Command Deck, and type to find the prompt.
3. Press **Enter** to insert it into the app you were in, or **Alt+Enter** to copy it. On macOS, inserting needs PromptPro allowed under System Settings › Privacy & Security › Accessibility; until then the prompt is put on the clipboard for you to paste.
4. In the browser, open the extension's side panel to insert the same prompts into a page, or select text on a page, right-click it and choose **PromptPro: Save Selection as Prompt**.

The [manual](docs/manual/README.md) covers each part of the app, one page per part.

## How it works

PromptPro stores everything in a SQLite database, `promptpro.db`, in its app data folder:

| Platform | Folder |
| --- | --- |
| macOS | `~/Library/Application Support/com.promptpro.dev/` |
| Linux | `~/.local/share/com.promptpro.dev/` |

The database is not encrypted. **Settings** shows the folder and makes backups. The extension reaches the app through a native messaging helper (`promptpro-host`) over standard input and output; it opens no network ports. The command line program, `promptpro-cli`, opens the database read-only, except when you add, edit, favourite, delete, restore or import prompts or save a comparison with it, or to add and edit for an agent you gave write access. Without the desktop app, the extension keeps working from the browser's own storage.

Every user workflow has an ID in the [workflow inventory](docs/workflows.md), and each one marked `verified` there has an end-to-end test that drives the real, built app. The manual gives the ID wherever a statement is about a verified workflow.

## Documentation

- [Manual](docs/manual/README.md): how to install PromptPro and use each part of it.
- [Release notes](RELEASE_NOTES.md): what each version changed, how its files were built, and what was checked.
- [Roadmap](ROADMAP.md): what is planned next, what comes later and what is being explored.
- [Security](SECURITY.md): how PromptPro keeps your data contained, and how to report a vulnerability. The [security audit](docs/security-audit-2026-11.md) has the detail.
- [Workflows](docs/workflows.md): every user workflow, and the test that verifies it.
- [Architecture](docs/architecture/README.md): the layers, every backend command and its callers, and the extension's protocol. [Screen by screen](docs/architecture/exhibit.md) is a tour with the evidence behind each screen.
- [Developer guide](docs/DEVELOPER_GUIDE.md): layout, building from source and the checks. [Contributing](CONTRIBUTING.md) says what a change needs.
- [Release checklist](docs/RELEASE_CHECKLIST.md): the gates and hand checks before a release.

## License

Apache License 2.0. See [LICENSE](LICENSE).

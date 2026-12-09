# Install

PromptPro runs on macOS (Apple Silicon) and Linux (x86_64). There is no Windows or Intel Mac build.

## Get the files

Each release on the repository's [Releases page](https://github.com/jacob-adm/promptpro/releases) includes:

| Platform | File |
| --- | --- |
| macOS (Apple Silicon) | `PromptPro_<version>_aarch64.dmg` |
| Linux (x86_64) | `.deb` or `.AppImage` |
| Browser extension | `promptpro-extension-<version>.zip` |

The release notes list a SHA-256 sum for each file.

## macOS

1. Open the `.dmg` and drag PromptPro to Applications.
2. The build is not signed by a registered developer or notarized, so macOS will not open it the first time: it says Apple could not verify the app. Choose **Done**, open System Settings › Privacy & Security, scroll to the message about PromptPro and choose **Open Anyway**.

## Linux

Install the `.deb` with `sudo apt install ./<file>.deb`, which also installs the libraries it needs. Each release's `.deb` is installed and started on a clean Ubuntu 22.04 before it is published.

To use the `.AppImage`, make it executable (`chmod +x <file>.AppImage`) and run it.

## Browser extension

1. Start the desktop app once. Starting it registers the helper the extension talks to. If you run the app from the disk image, from your downloads or as an `.AppImage`, PromptPro keeps a copy of the helper (`promptpro-host`) in its data folder, so the extension still works after the app closes.
2. Unzip the extension. In Chrome or another Chromium-based browser, open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked**, and select the unzipped folder.

For Firefox, see [Browser extension](browser-extension.md). The extension is not on the Chrome Web Store or addons.mozilla.org yet.

## Updates

There is no auto-update. To update, install the new version the same way; your data stays where it is.

## Where your data lives

PromptPro stores everything in a SQLite database, `promptpro.db`, in its app data folder:

| Platform | Folder |
| --- | --- |
| macOS | `~/Library/Application Support/com.promptpro.dev/` |
| Linux | `~/.local/share/com.promptpro.dev/` |

The database is not encrypted. **Settings** shows the folder and makes backups; see [Settings](settings.md) and [Export and import](export-and-import.md).

---

[Manual home](README.md) · [Open PromptPro →](open.md)

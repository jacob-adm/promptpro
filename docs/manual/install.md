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

The app and the disk image are signed with a Developer ID certificate and notarized by Apple.

1. Open the downloaded `.dmg`.
2. If an older PromptPro is running, quit it. Drag PromptPro to Applications, replacing the old copy.
3. Open PromptPro from Applications. macOS says PromptPro was downloaded from the internet and asks whether to open it. Choose **Open**.

The `.app.zip` skips step 1: unzip it, move PromptPro to Applications and do step 3.

After an update from 1.1.9 or earlier, the Command Deck may say PromptPro needs keyboard control although its switch is on under System Settings › Privacy & Security › Accessibility. macOS ties that permission to how the app is signed, and the signature changed in 1.1.10, so turning the switch on is not enough. Remove PromptPro from the list with **−**, or run `tccutil reset Accessibility com.promptpro.dev` in Terminal, then add it again with **+** and choose PromptPro in Applications. This is needed once.

Releases 1.1.9 and earlier are not notarized. For those, macOS says Apple could not verify the file: choose **Done**, then **Open Anyway** in System Settings › Privacy & Security, once for the disk image and once for the app.

## Linux

Install the `.deb` with `sudo apt install ./<file>.deb`, which also installs the libraries it needs. Each release's `.deb` is installed and started on a clean Ubuntu 22.04 before it is published. **It does not install on Ubuntu 24.04 or Debian 13:** they no longer have a library it needs, `libwebkit2gtk-4.0-37`. There, use the `.AppImage`.

To use the `.AppImage`, make it executable (`chmod +x <file>.AppImage`) and run it. If it says it needs FUSE, install it with `sudo apt install libfuse2` on Ubuntu 22.04 or `sudo apt install libfuse2t64` on Ubuntu 24.04. On 24.04 the app inside the 1.1.22 AppImage was started in a container, not on a real desktop.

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

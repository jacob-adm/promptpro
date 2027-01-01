# PromptPro release checklist

Run this before publishing a release, on each operating system the release ships for. Every item must pass. If one fails or cannot be checked, list it under **Known gaps** in [RELEASE_NOTES.md](../RELEASE_NOTES.md) instead of leaving it out.

The automated gates cover most workflows ([workflows](workflows.md)). This list holds what they cannot cover: the workflows marked *manual* there, and checks that need a real desktop, a real browser or a permission a fresh build does not have.

## 1. Build and gates, on the release commit

Build the macOS files with `ci/macos/release.sh <out-dir> . <commit>` on a Mac that has the Developer ID certificate and the notary key its header names: it builds that commit with `npm run build:macos`, signs every program and the disk image with the Developer ID, has Apple notarize them, checks each with Gatekeeper and prints their SHA-256 sums. Build the Linux files with `ci/linux/release.sh <out-dir> . <commit>`, which runs on any machine with Docker: it builds the `.deb` and the AppImage for x86_64 from that commit, starts each on a clean Ubuntu 22.04 (the AppImage unpacked, next to a desktop's font and graphics libraries), and prints their SHA-256 sums. On a Mac, do not use `npm run tauri build`: its disk image step copies the new app over the one in `/Applications`.

| Gate | Command | Passes when |
| :--- | :--- | :--- |
| Linux build and tests | `ci/linux/run.sh . <commit>` | It prints `=== ALL PASSED` |
| Linux workflows, on the real app | `ci/e2e/run.sh . <commit>` | It reports `# fail 0` and prints `=== ALL PASSED` |
| macOS workflows, on the real app | `ci/macos/run.sh . <commit>`, on a Mac you do not use while it runs | It exits 0 with no failed check |
| Windows build and Rust tests, under Wine | `ci/windows/run.sh . <commit>` | It prints `=== ALL PASSED` |

The Windows gate compiles the app and the extension helper for Windows in Docker and runs the Rust tests of that build under Wine. Wine is not Windows, and the gate never starts the app.

The app itself runs in a trial on GitHub's Windows Server 2022: `.github/workflows/windows-trial.yml` builds an unsigned installer, installs it, and inserts a prompt into Notepad, Edge and a terminal through the Command Deck. Then it runs the browser extension's workflows with the installed app in Chrome, Edge and Firefox, and without the app in Chrome and Edge. It runs when the branch `windows-trial` is pushed, and keeps screenshots and a result list but not the installer. It is no release test: Windows 10 and 11 and pictures have not been tried. Ship no Windows files, and say so in the release notes.

## 2. By hand on macOS

Use the release build, installed in Applications, on a Mac with Chrome.

1. **Insert into the app you were using (W-52).** Allow PromptPro in System Settings › Privacy & Security › Accessibility. Open TextEdit and click into a document. Press **Cmd+Shift+Space**, choose a prompt and press **Enter**. The Deck closes and the prompt's text appears in TextEdit. Then remove PromptPro from that Accessibility list and try again: the Deck comes back and says PromptPro needs keyboard control, and the prompt is on the clipboard. Add it back afterwards.
2. **The Deck's shortcut.** Press **Cmd+Shift+Space** in another app, such as Safari. The Deck opens in front of it. On Linux this is checked by the gate (W-53).
3. **A prompt hotkey with blanks.** Give a prompt containing `{{topic}}` a hotkey (open it, click its hotkey field, press **Ctrl+Option+J**). In TextEdit, press that hotkey. The Deck opens on **Fill in the blanks**. Type a topic and press **Enter**. The filled text appears in TextEdit. On Linux this is checked by the gate (W-62, W-112).
4. **The menu bar menu (W-84).** Click the PromptPro icon in the menu bar. **Open PromptPro** shows the main window. **Command Deck…** opens the Deck. With TextEdit in front, a prompt under **Favorite prompts** is inserted into it. **Pause clipboard capture** changes to **Resume clipboard capture**, and text you copy then does not appear in the Inbox.
5. **Open a prompt in an external editor (W-12).** Open a prompt and click **Open in external editor**. Its Markdown file opens in your default editor. Change a word and save. Within a few seconds the change appears in PromptPro.
6. **Install from a download.** Download the release's `.dmg` with a browser and follow [Install](manual/install.md) from the downloads folder: the disk image opens without a warning, and macOS asks once whether to open the app, with no **Open Anyway**. Afterwards `promptpro-cli --version` in Terminal prints the release's version.

## 3. By hand on Linux

Use the release `.deb` or AppImage, installed, on a desktop session. Note in the release notes whether the session was X11 or Wayland, and which desktop.

1. **Insert into the app you were using (W-52).** Open a text editor and click into a document. Press **Ctrl+Shift+Space**, choose a prompt and press **Enter**. The prompt's text appears in the editor.
2. **The tray menu (W-84).** Open the PromptPro tray icon's menu and check the same items as on macOS (step 4 above).
3. **Open a prompt in an external editor (W-12).** As on macOS (step 5 above).

## 4. The browser extension in real browsers

The gates load the extension into Playwright's Chromium. On macOS the gate also loads it into the installed Google Chrome, which no longer accepts an unpacked extension from the command line, over the DevTools pipe (W-117). That run checks the helper the app registered for Chrome, the picker and a side panel card inserting app prompts into a page, and Save Selection reaching the app's library. It also loads it into Firefox as a temporary add-on (W-122). Check by hand what the gates do not cover: Chrome and Firefox on Linux and Windows, Brave and Edge on every OS, and the keyboard commands below. In Firefox, load it from `about:debugging` › **This Firefox** › **Load Temporary Add-on…**.

1. **Load it.** Open `chrome://extensions` (in Brave `brave://extensions`, in Edge `edge://extensions`), turn on **Developer mode**, choose **Load unpacked** and pick the `chrome-extension` folder of the release commit. Its ID must be `mihcngkohajpobianghmkjpecnmagkin`; another ID means the helper will refuse it.
2. **It reaches the app.** With PromptPro running, open the side panel. It shows **Host Active**. A prompt you save in the app appears in the side panel after you click its sync button (the circular arrow), and one you save from the side panel appears in the app.
3. **Its keyboard commands (W-107).** On a web page, press **Cmd+Shift+P** (macOS) or **Alt+Shift+P** (Linux and Windows): the side panel opens. On a supported site such as `chatgpt.com`, press **Cmd+Shift+K** or **Alt+Shift+K**: the prompt picker opens on the page.

## 5. Record the result

In [RELEASE_NOTES.md](../RELEASE_NOTES.md), add:

- **Checked on**: each OS and version, each browser and version, and the date.
- **Known gaps**: every item above that failed or was not checked, with the OS it applies to.

# PromptPro release notes

PromptPro is an offline-first macOS and Linux prompt manager. Its browser extension, for Chrome and other Chromium browsers and for Firefox, reads and writes the same prompt library.

## v1.1.22 (2026-12-31)

1.1.22 closes eight gaps found by a review of the whole product: in the browser extension's picker, in what PromptPro asks before a prompt acts, and in how it keeps your earlier texts and backups. It is meant for everyone. Some prompts will ask for your permission once more after the update; see [Changes to know about](#changes-to-know-about).

### What's new since v1.1.21

- **Fix: a web page can no longer open the prompt picker by itself.** The picker of the browser extension now works only when you open it. Before, a page on a site the extension supports could load it unseen, and one click of yours there could have given that page a prompt.
- **Fix: a change to an included prompt asks for permission again.** Before, a prompt you had allowed kept its permission when another prompt it includes was changed, unless the change altered which files it uses or whether it presses Enter.
- **Fix: a prompt that types its text (`[MIMIC]`) asks before its first use.** A line break in typed text can act as Enter.
- **Fix: a huge number in a code such as `[TAB=…]` no longer stops the program.** A prompt with a number above 1000 is refused, with the reason.
- **Fix: many quick edits no longer push out your earlier texts.** PromptPro still keeps 50 automatic versions of a prompt. When there are more, the text that was in use for the shortest time goes, never the first one or the newest 10.
- **Fix: backups made by hand no longer push out the daily ones.** The newest 14 of each are kept, and a backup made by hand no longer takes the place of that day's daily one.
- **Fix: `{{include:name}}` never switches to another prompt silently.** When no prompt fits the name, or more than one does, PromptPro says so and inserts nothing.
- **Libraries with published security advisories are updated:** `zbus` and `zvariant` in the Linux app, where 1.1.21 still had the old ones, and `ws`, `js-yaml`, `parse5`, `minimatch` and `@isaacs/nonrecursive-glob-match`, which are used only to build and test PromptPro.
- **Corrected pages:** the README and [SECURITY.md](SECURITY.md) now say exactly when a prompt can leave your computer and which commands write to your library, and the [install page](docs/manual/install.md) says where the `.deb` does not install.

### Changes to know about

- A prompt that uses files or presses Enter by itself and also includes another prompt asks for permission once more. So does each prompt with `[MIMIC]`.
- An include whose name fits several prompts worked before, with one of them; now it is refused. Write more of how the prompt starts, or use its ID.
- The picker inserts nothing while the page hides or covers it, and says so. That also happens on a page that a dark-mode tool recolors with a filter; use the side panel there.
- **The `.deb` does not install on Ubuntu 24.04 or Debian 13.** Use the `.AppImage` there. This was already so in earlier releases, and their notes did not say it.
- The notes of 1.1.21 named only the advisory in `parse5`. They did not name the three in `zbus` and `zvariant`, or those in the other build and test tools above: the check that should have stopped the release did not stop it. It does now. By the descriptions of the three, another program on the same computer could cut the Linux app off from the desktop's message bus (D-Bus), use up its memory or make it crash.

### Files

| Platform | Files |
| --- | --- |
| macOS (Apple Silicon) | `PromptPro_1.1.22_aarch64.dmg`, `PromptPro_1.1.22_aarch64.app.zip`, `promptpro-host-1.1.22-macos-aarch64` |
| Linux (x86_64) | `prompt-pro_1.1.22_amd64.deb`, `prompt-pro_1.1.22_amd64.AppImage` |
| Browser extension | `promptpro-extension-1.1.22.zip` (Chrome: **Load unpacked**; Firefox: temporary add-on) |

`promptpro-cli` is inside the app zip, the disk image and the Linux files; it is not a separate download. No Windows files are attached to this release (see Known gaps). The [install page](docs/manual/install.md) has the steps for each file.

### How the files are built

The v1.1.22 files were built by hand on 2026-12-31 on an Apple Silicon Mac running macOS 26.7.3, from commit `1c6c4b1` of the development history. That history is not published: this repository's 1.1.22 commit is the tree of that commit with these release notes, the test that checks them, a clearer macOS window test, and one updated sentence on the install page. No hosted build exists for this release.

- macOS: `ci/macos/release.sh`, which runs `npm ci` and `npm run build:macos` (Tauri CLI 1.6.3) in a clean copy of the commit, with the Developer ID Application certificate of team `74P86QE43S` and an App Store Connect API key. Tauri signs every program and the bundle with the hardened runtime and a secure timestamp, has Apple notarize the app and staples the ticket to it before it makes the disk image; the script then signs, notarizes and staples the disk image and notarizes the helper.
- Linux: `ci/linux/release.sh`, which builds both files from the commit in a `linux/amd64` Ubuntu 22.04 container (Docker 29.10.1, emulated on the Mac) and starts each on a clean Ubuntu 22.04 before it prints their sums.
- The extension zip is the `chrome-extension` folder of the commit.

To check the files:

```bash
gh release download v1.1.22 --repo jacob-adm/promptpro && shasum -a 256 -c SHA256SUMS.txt
```

On a Mac, `spctl -a -vv -t open --context context:primary-signature PromptPro_1.1.22_aarch64.dmg` also shows that Apple notarized the disk image.

| File | SHA-256 |
| --- | --- |
| `PromptPro_1.1.22_aarch64.dmg` | `16be3620b38207f2fef61c80f1c85375635ce018668da4e60adfc112a61cfd4d` |
| `PromptPro_1.1.22_aarch64.app.zip` | `e2db3a3924ee6e584c2fc92e9105cd6c92d852aa0df33606627aacc06716a875` |
| `promptpro-host-1.1.22-macos-aarch64` | `60cdfc92aba7e8ec894609f2883675ab7472e6a848310d27fdd63798f59a6942` |
| `prompt-pro_1.1.22_amd64.deb` | `d9077df906e01aafb6ce931060d26986fc7c06efc08dfb4da12bd762af6dc855` |
| `prompt-pro_1.1.22_amd64.AppImage` | `dbdaf099ef19829017673df2673a1fd6aa4637cf2b03916c1a3e12450c3a5d85` |
| `promptpro-extension-1.1.22.zip` | `272bfcd12fd57431882a9c74ec45221baa5176be9e1c484b7933b98786ba3895` |

### Verification

On 2026-12-31, by the gates in [docs/RELEASE_CHECKLIST.md](docs/RELEASE_CHECKLIST.md), all on commit `1c6c4b1`:

- `ci/linux/run.sh` passed: 362 Rust and 701 frontend tests, both dependency checks, and the `.deb` installed and started on a clean Ubuntu 22.04.
- `ci/e2e/run.sh` passed 115 of 115 workflow checks. One of them now also has a web page load the picker by itself: it lists nothing.
- `ci/windows/run.sh` passed: the Windows build compiles and its Rust tests pass under Wine; the app is not started.
- `ci/macos/run.sh` passed 38 of 39 checks on the real macOS app. In the check that closes the main window and opens it again (W-152), macOS answered with an error when the test asked for the list of windows. macOS gives the same answer when an app has quit, and the test did not tell the two apart, so what happened in that run is not known. The test now does, and the check then passed 13 times out of 13 on the same build, with PromptPro still running each time; macOS had saved no crash report for PromptPro.

The developer tools tab is checked on pages with one planted fault each and on sound pages, in Chromium on Linux (W-140) and in Firefox and Google Chrome on macOS (W-141). The pages were written together with the tab's rules, so they say little about other websites. Recorded steps are checked there too, with real clicks and typing, over two pages.

Gatekeeper (`spctl`) accepts the app unpacked from the release zip, with `unzip` and with `ditto`, and the release disk image, each as `source=Notarized Developer ID`, and `xcrun stapler validate` passes on both. Apple's notary service accepted the app, the disk image and the helper. `promptpro-cli` inside the zipped app reports 1.1.22.

### Checked on

- macOS 26.7.3, Apple Silicon, 2026-12-31: the automated gates and the signature checks above.
- Ubuntu 22.04 (in a container with a virtual display), 2026-12-31: the automated gates above. The x86_64 release files, emulated: the `.deb` installed with `apt` and started; the AppImage's contents, unpacked from the release file, started next to a desktop's font and graphics libraries, on Ubuntu 22.04 and on 24.04.
- The hand checks in sections 2 to 4 of the release checklist were not run for 1.1.22, and the release's download had not been opened by hand when these notes were written.

### Known gaps

- **The macOS gate:** in its one full run, the check that closes the main window failed once. It did not happen again in 13 repeats (see Verification).
- **The picker on a page, in Firefox:** Firefox notices a hidden picker, but not every kind of cover, such as something see-through laid over it. A page could still trick you into choosing a prompt there.
- **The picker in the first second after it opens:** a choice made while the page still hides it goes through if the page shows it within that second.
- **`[MIMIC]` in the browser extension without the app:** the text is typed into the page's text box without asking first. The extension puts in the characters and does not press Enter. This was read in the code, not tried.
- **Includes in the browser extension without the app:** the code goes in as written, and its name is asked for as if it were a blank.
- **Text you save as a prompt** is part of that prompt from then on: a code in it, such as `[CLIPBOARD]`, acts when you use it.
- **Brackets and filters:** when the clipboard holds both text from outside and brackets that the prompt added to it, a filter that searches for brackets finds only the outside ones.
- **The clip queue hotkey:** if notifications are off for PromptPro, the clip is added without any sign outside the app. The look of the notification was not checked on each system.
- **Saving a selection from other apps:** the tests call the same code as the menu item; the item was chosen from the menu in iTerm2 and Terminator with 1.1.19, not again since, and not in Terminal. What happens on macOS when PromptPro is not running was not checked. With the AppImage, the Terminator item works only after you link `promptpro-cli` into a folder on your `PATH`.
- **The shared theme:** the app looks for a change every 3 seconds, and only while its window is visible. An open side panel or developer tools tab takes over the app's theme when you move the pointer to it or click in it. A theme chosen in the extension while the library cannot be reached is sent later and then replaces the app's. The light side panel was not looked at in Firefox.
- **Keyboard focus on Linux** was tested with X11 and the openbox window manager, not with GNOME, KDE or Wayland.
- **The developer tools tab, limits:** frames from other sites cannot be read. Chrome does not record errors inside embedded frames of the same site. Firefox does not say why a request got no answer and does not report layout jumps, and there the tab can lose its connection after several page changes. A recording leaves out steps inside embedded frames, hovering and scrolling, and can miss errors in the first moment after a page opens. When a step leads to another site, that step can be missing, and the recorded steps, without what was typed, can stay in the tab's session storage until the tab is closed.
- **The developer tools tab, not tried:** the reload fixes of 1.1.19 in Firefox; Brave and Edge; and Chrome or Firefox on a real Linux desktop.
- **Clips in a prompt:** taking clips from the queue is tested through the Command Deck's copy. A hotkey, the menu bar menu and a prompt's Copy button use the same code but were not tried with clips. A pinned clip number that does not exist gives nothing, without a message. A value with two filters gets neither. The browser extension does not use the app's queue, and counts its own clips from 0.
- **The browser extension, checked in Chromium and not in Firefox:** empty blanks, codes in an answer, and Export prompts.
- **Export prompts:** a favorite set without the app does not count as an edit, so importing again does not carry it to a library that already has the prompt.
- **Blanks in the browser extension without the app:** a blank written with a default or choices, such as `{{tone=formal}}` or `{{length:short|long}}`, is asked for but not filled: the code itself goes into the page. Use `{{tone}}` there, or connect the app. A code in the default or a choice of a `[PROMPT]` or `[PROMPTOPTIONS]` blank goes in as text.
- **File prompts in the browser extension's picker on a page:** the picker does not say that a prompt which reads or writes files still needs your permission in the app; it inserts the preview. The side panel does say it. This was read in the code, not tried.
- **Typing while a save is running:** what you type between pressing Save and the end of the save, normally a few milliseconds, is lost.
- **Closing the window on Windows:** an opened-again window has its normal size by the same code; it was not looked at there.
- **Comparing on models not tried for real:** llama.cpp, Jan and vLLM, and every paid service except OpenRouter, were tested only against a stand-in. The real services were reached with an invalid key, and each refused it.
- **Keys** were saved, replaced and removed for real in the macOS keychain only, not on Linux or Windows.
- **Picking after inputs from a pipe** was tried by hand on macOS only and has no automated test.
- **An answer can give its prompt away,** for example by its length or language, even though the prompt is not named.
- **Signing, checked by hand:** whether `promptpro-cli` started from a terminal runs before the downloaded app has been opened once was not checked; the manual still says to open the app first.
- **The command line program** has not been run on Linux outside a container, and not on Windows. Over MCP, the tools for history, restoring, favorites and waiting were checked with test clients, not in each app the manual names.
- **Backups on a disk without hard links,** such as some USB sticks: two backups that end in the same instant could take the same name, and one would replace the other. This was read in the code, not tried.
- **The Inbox page** does not show an item that the command line deletes or restores until you open the page again.
- **Import speed** was measured on one Mac with short made-up prompts. Prompts that include other prompts still read the library, so a file full of those takes longer. The automated test would not notice the old slowness coming back.
- **Hand checks not run for 1.1.22:** on macOS, inserting with Accessibility allowed in an installed copy (W-52), the Deck's shortcut over another app, a prompt hotkey with blanks, the rest of the menu bar menu (W-84) and opening a prompt in an external editor (W-12); on Linux, inserting into another app (W-52), the tray menu (W-84) and the external editor (W-12); the extension's keyboard commands (W-107); Brave and Edge.
- **Tooltips** outside the prompt editor were checked by unit tests and the end-to-end workflows, not looked at by hand.
- **Pausing at the moment a filter is saved:** a pause from the menu in the instant the Inbox is saving a filter can still be undone by that save.
- **Restoring a backup** was not tried on macOS, and undoing a restore has no test.
- **Menu bar icon on a light menu bar** was not looked at; a template image follows the menu bar's colour.
- **Linux:** the files have not been run on a real x86_64 computer or in a desktop session (X11 or Wayland), only emulated in containers. The `.AppImage` was not executed as a file: its contents were unpacked from it and started. An AppImage relies on the font and graphics libraries of a desktop system, and on FUSE to run directly. The Linux files are not signed; check them against the sums above.
- **Windows:** no Windows files. The app compiles for Windows and its Rust tests pass under Wine, but it has never been started on Windows.
- **Firefox:** temporary add-on only until a signed listing exists. Chrome: not on the Chrome Web Store.
- No auto-update, and no Intel macOS build.

## v1.1.21 (2026-12-31)

1.1.21 lets the [command line](docs/manual/command-line.md) do most of what the app does with your library: organize it, wait for the next prompt, keep versions, pin clips, save from the Inbox and make a backup. Several agents or scripts can now work in one library without undoing each other. It also fixes backups that were cut off and still counted as good ones.

### What's new since v1.1.20

- **New: edits made at the same moment do not undo each other.** `promptpro-cli edit --append` adds to the end of a prompt, and `--if-category` changes a prompt only while it is in that category, so that one of several agents gets it.
- **New: `promptpro-cli wait`** waits until a prompt is in a category, prints it and ends. `--take` moves it in the same step, and only one of several waiting agents gets it.
- **New: `category`, `context` and `library` commands** list, create, rename and fill what the app shows on its Prompts and Libraries pages. `list` can sort, limit, and show one context or library.
- **New: `promptpro-cli backup`** copies the library to its backups folder, and `--list` shows the backups.
- **New: `promptpro-cli checkpoint`** keeps a version of a prompt, with a note.
- **New: `promptpro-cli pin` and `promptpro-cli inbox`** list your pinned clips and what you copied, and add, save, remove or restore them.
- **New for agents, over MCP:** `prompt_history` and `wait_for_prompt`, and, only with `--allow-write`, `restore_prompt` and `favorite_prompt`. No agent tool deletes a prompt or reads the Inbox.
- **Fix: a backup that was cut off or ran out of disk space is no longer taken for a good one.** It stayed in the list, and the app then made no other backup that day.
- **Fix: a large import is much faster.** 5,000 short prompts took 18 seconds on the test Mac and now take 0.9.
- **Fix: the macOS app zip can be unpacked with `unzip` in a terminal.** The zip of 1.1.20 then gave an app that macOS called damaged. The disk image was not affected.
- **The open app also shows changes to contexts, libraries and pinned clips** that are made outside it.

### Changes to know about

- An agent that can run commands on your computer can also run `promptpro-cli inbox`, which shows what you copied. No agent tool offers it.
- A backup that could not be finished can leave a file named `unfinished-promptpro-…` in the backups folder. It is not a backup, and a later backup removes it once it is a day old.

### Files

| Platform | Files |
| --- | --- |
| macOS (Apple Silicon) | `PromptPro_1.1.21_aarch64.dmg`, `PromptPro_1.1.21_aarch64.app.zip`, `promptpro-host-1.1.21-macos-aarch64` |
| Linux (x86_64) | `prompt-pro_1.1.21_amd64.deb`, `prompt-pro_1.1.21_amd64.AppImage` |
| Browser extension | `promptpro-extension-1.1.21.zip` (Chrome: **Load unpacked**; Firefox: temporary add-on) |

`promptpro-cli` is inside the app zip, the disk image and the Linux files; it is not a separate download. No Windows files are attached to this release (see Known gaps). The [install page](docs/manual/install.md) has the steps for each file.

### How the files are built

The v1.1.21 files were built by hand on 2026-12-31 on an Apple Silicon Mac running macOS 26.7.3, from commit `031eb32` of the development history. That history is not published: this repository's 1.1.21 commit is the tree of that commit with these release notes, the test that checks them, and a corrected `ci/macos/release.sh` with its test. The macOS files were built with that corrected script; only how it packs and checks the app zip changed. No hosted build exists for this release.

- macOS: `ci/macos/release.sh`, which runs `npm ci` and `npm run build:macos` (Tauri CLI 1.6.3) in a clean copy of the commit, with the Developer ID Application certificate of team `74P86QE43S` and an App Store Connect API key. Tauri signs every program and the bundle with the hardened runtime and a secure timestamp, has Apple notarize the app and staples the ticket to it before it makes the disk image; the script then signs, notarizes and staples the disk image and notarizes the helper.
- Linux: `ci/linux/release.sh`, which builds both files from the commit in a `linux/amd64` Ubuntu 22.04 container (Docker 29.10.1, emulated on the Mac) and starts each on a clean Ubuntu 22.04 before it prints their sums.
- The extension zip is the `chrome-extension` folder of the commit.

To check the files:

```bash
gh release download v1.1.21 --repo jacob-adm/promptpro && shasum -a 256 -c SHA256SUMS.txt
```

On a Mac, `spctl -a -vv -t open --context context:primary-signature PromptPro_1.1.21_aarch64.dmg` also shows that Apple notarized the disk image.

| File | SHA-256 |
| --- | --- |
| `PromptPro_1.1.21_aarch64.dmg` | `a29080880fd87bcd975512beb88a6c5f5ac68a1646e9c4ce26f9ac49f18e078d` |
| `PromptPro_1.1.21_aarch64.app.zip` | `a6f4ea594e578f2103fc39f212ed385186cc62cac532d231b22da9f1a8b41941` |
| `promptpro-host-1.1.21-macos-aarch64` | `4c42c0e0a4d65af0d714b88464f6fdbc9bc9c25839669274294292b695fee6d1` |
| `prompt-pro_1.1.21_amd64.deb` | `781a56a36fc83102d65ad4f592cb51dc0732ad522589a4989ea870342ef99f59` |
| `prompt-pro_1.1.21_amd64.AppImage` | `38cb09e67bdc6a4be3b8d32287d6eafad5d8ea67a7f12b409f98c72df3bcd142` |
| `promptpro-extension-1.1.21.zip` | `d13a0983e97ab44c0a85253128b86c3eb6b6919e4e132e78dcc54c1413f7a1f3` |

### Verification

On 2026-12-31, by the gates in [docs/RELEASE_CHECKLIST.md](docs/RELEASE_CHECKLIST.md), all on commit `031eb32`:

- `ci/linux/run.sh` passed: 349 Rust and 663 frontend tests, and the `.deb` installed and started on a clean Ubuntu 22.04.
- `ci/e2e/run.sh` passed 115 of 115 workflow checks on the first run.
- `ci/windows/run.sh` passed: the Windows build compiles and its Rust tests pass under Wine; the app is not started. On the commit before, which differs only in this test, one test failed in both runs: the command that reads the clipboard took longer than the 10 seconds the test allowed. In a separate measurement it took 10.7 seconds and ended by itself, because Wine first starts its own desktop. The test now allows 30 seconds.
- `ci/macos/run.sh` passed all 39 checks on the real macOS app in its second run. The first run passed 38: in one part of the check of the developer tools tab in Google Chrome (W-141), the tab did not open within 40 seconds. The same check then passed twice by itself, and the test's Chrome was started another 143 times, five at a time, and opened the tab within 3 seconds each time. The cause is not known.

The developer tools tab is checked on pages with one planted fault each and on sound pages, in Chromium on Linux (W-140) and in Firefox and Google Chrome on macOS (W-141). The pages were written together with the tab's rules, so they say little about other websites. Recorded steps are checked there too, with real clicks and typing, over two pages.

Gatekeeper (`spctl`) accepts the app unpacked from the release zip, with `unzip` and with `ditto`, and the release disk image, each as `source=Notarized Developer ID`, and `xcrun stapler validate` passes on both. Apple's notary service accepted the app, the disk image and the helper. `promptpro-cli` inside the zipped app reports 1.1.21.

### Checked on

- macOS 26.7.3, Apple Silicon, 2026-12-31: the automated gates and the signature checks above.
- Ubuntu 22.04 (in a container with a virtual display), 2026-12-31: the automated gates above. The x86_64 release files, emulated: the `.deb` installed with `apt` and started; the AppImage's contents, unpacked from the release file, started next to a desktop's font and graphics libraries.
- The hand checks in sections 2 to 4 of the release checklist were not run for 1.1.21, and the release's download had not been opened by hand when these notes were written.

### Known gaps

- **The macOS gate:** in the first of two runs the developer tools tab did not open once in Google Chrome. It did not happen again, and the cause is not known (see Verification). Whether it can happen in everyday use is not known.
- **Text you save as a prompt** is part of that prompt from then on: a code in it, such as `[CLIPBOARD]`, acts when you use it.
- **Brackets and filters:** when the clipboard holds both text from outside and brackets that the prompt added to it, a filter that searches for brackets finds only the outside ones.
- **The clip queue hotkey:** if notifications are off for PromptPro, the clip is added without any sign outside the app. The look of the notification was not checked on each system.
- **Saving a selection from other apps:** the tests call the same code as the menu item; the item was chosen from the menu in iTerm2 and Terminator with 1.1.19, not again since, and not in Terminal. What happens on macOS when PromptPro is not running was not checked. With the AppImage, the Terminator item works only after you link `promptpro-cli` into a folder on your `PATH`.
- **The shared theme:** the app looks for a change every 3 seconds, and only while its window is visible. An open side panel or developer tools tab takes over the app's theme when you move the pointer to it or click in it. A theme chosen in the extension while the library cannot be reached is sent later and then replaces the app's. The light side panel was not looked at in Firefox.
- **Keyboard focus on Linux** was tested with X11 and the openbox window manager, not with GNOME, KDE or Wayland.
- **The developer tools tab, limits:** frames from other sites cannot be read. Chrome does not record errors inside embedded frames of the same site. Firefox does not say why a request got no answer and does not report layout jumps, and there the tab can lose its connection after several page changes. A recording leaves out steps inside embedded frames, hovering and scrolling, and can miss errors in the first moment after a page opens. When a step leads to another site, that step can be missing, and the recorded steps, without what was typed, can stay in the tab's session storage until the tab is closed.
- **The developer tools tab, not tried:** the reload fixes of 1.1.19 in Firefox; Brave and Edge; and Chrome or Firefox on a real Linux desktop.
- **`parse5`,** used only by the tests, has a published advisory; the fix needs a larger update of the test tools.
- **Clips in a prompt:** taking clips from the queue is tested through the Command Deck's copy. A hotkey, the menu bar menu and a prompt's Copy button use the same code but were not tried with clips. A pinned clip number that does not exist gives nothing, without a message. A value with two filters gets neither. The browser extension does not use the app's queue, and counts its own clips from 0.
- **The browser extension, checked in Chromium and not in Firefox:** empty blanks, codes in an answer, and Export prompts.
- **Export prompts:** a favorite set without the app does not count as an edit, so importing again does not carry it to a library that already has the prompt.
- **Blanks in the browser extension without the app:** a blank written with a default or choices, such as `{{tone=formal}}` or `{{length:short|long}}`, is asked for but not filled: the code itself goes into the page. Use `{{tone}}` there, or connect the app. A code in the default or a choice of a `[PROMPT]` or `[PROMPTOPTIONS]` blank goes in as text.
- **File prompts in the browser extension's picker on a page:** the picker does not say that a prompt which reads or writes files still needs your permission in the app; it inserts the preview. The side panel does say it. This was read in the code, not tried.
- **Typing while a save is running:** what you type between pressing Save and the end of the save, normally a few milliseconds, is lost.
- **Closing the window on Windows:** an opened-again window has its normal size by the same code; it was not looked at there.
- **Comparing on models not tried for real:** llama.cpp, Jan and vLLM, and every paid service except OpenRouter, were tested only against a stand-in. The real services were reached with an invalid key, and each refused it.
- **Keys** were saved, replaced and removed for real in the macOS keychain only, not on Linux or Windows.
- **Picking after inputs from a pipe** was tried by hand on macOS only and has no automated test.
- **An answer can give its prompt away,** for example by its length or language, even though the prompt is not named.
- **Signing, checked by hand:** whether `promptpro-cli` started from a terminal runs before the downloaded app has been opened once was not checked; the manual still says to open the app first.
- **The command line program** has not been run on Linux outside a container, and not on Windows. Over MCP, the tools for history, restoring, favorites and waiting were checked with test clients, not in each app the manual names.
- **Backups on a disk without hard links,** such as some USB sticks: two backups that end in the same instant could take the same name, and one would replace the other. This was read in the code, not tried.
- **The Inbox page** does not show an item that the command line deletes or restores until you open the page again.
- **Import speed** was measured on one Mac with short made-up prompts. Prompts that include other prompts still read the library, so a file full of those takes longer. The automated test would not notice the old slowness coming back.
- **Hand checks not run for 1.1.21:** on macOS, inserting with Accessibility allowed in an installed copy (W-52), the Deck's shortcut over another app, a prompt hotkey with blanks, the rest of the menu bar menu (W-84) and opening a prompt in an external editor (W-12); on Linux, inserting into another app (W-52), the tray menu (W-84) and the external editor (W-12); the extension's keyboard commands (W-107); Brave and Edge.
- **Tooltips** outside the prompt editor were checked by unit tests and the end-to-end workflows, not looked at by hand.
- **Pausing at the moment a filter is saved:** a pause from the menu in the instant the Inbox is saving a filter can still be undone by that save.
- **Restoring a backup** was not tried on macOS, and undoing a restore has no test.
- **Menu bar icon on a light menu bar** was not looked at; a template image follows the menu bar's colour.
- **Linux:** the files have not been run on a real x86_64 computer or in a desktop session (X11 or Wayland), only emulated in containers. The `.AppImage` was not executed as a file: its contents were unpacked from it and started. An AppImage relies on the font and graphics libraries of a desktop system, and on FUSE to run directly. The Linux files are not signed; check them against the sums above.
- **Windows:** no Windows files. The app compiles for Windows and its Rust tests pass under Wine, but it has never been started on Windows.
- **Firefox:** temporary add-on only until a signed listing exists. Chrome: not on the Chrome Web Store.
- No auto-update, and no Intel macOS build.

## v1.1.20 (2026-12-30)

1.1.20 shows what your agents and the command line change in the library while the app is open. It also fixes two faults on the Mac: the Command Deck did not always get the keyboard, and closing the main window could quit PromptPro. Text you type or paste into a blank can no longer act as a code. The browser extension can now save the prompts it keeps without the app to a file.

### What's new since v1.1.19

- **New: the open app shows changes made outside it by itself.** When an agent, `promptpro-cli` or the browser extension adds, edits or moves a prompt, the window shows it about a second later, without a click. Text you have not saved yet is kept.
- **Fix: opening a prompt with unsaved text again no longer undoes a change made outside in the meantime.** Only the fields you edited come back. Unsaved text left by 1.1.19 or older still comes back with its old category and context.
- **Fix: on macOS, the Command Deck takes the keyboard when the main window is on another screen.** Before, the Deck opened, but what you typed went to the main window.
- **Fix: on macOS, closing the main window keeps PromptPro running.** If the Deck had not been opened yet, closing the window quit the app, so hotkeys, clipboard capture and the menu bar icon stopped. A click on the Dock icon opens the window again, and Cmd+Q quits.
- **Fix: a main window that you open again has its normal size.** It came back at 800x600.
- **Security fix: text you type or paste into a blank is only text.** A code in it, such as `[CLIPBOARD]`, was filled in before. This holds in the app and in the browser extension, and closes a gap listed in the 1.1.19 notes.
- **New: [Export prompts](docs/manual/browser-extension.md) in the browser extension.** When the app is not connected, the side panel can save every prompt kept in the browser to a JSON file, which the app and `promptpro-cli` can import.
- **Security fix: the [command line](docs/manual/command-line.md) shows control characters in a prompt instead of printing them.** A shared or imported prompt could clear the terminal, change its title or write to its clipboard when you listed or showed it. `promptpro-cli use` still prints a prompt exactly as it is stored.
- **Fix: Save Selection names your own list when you blocked the site yourself.** It called the site a password manager, bank or sign-in site.

### Changes to know about

- A code you type into a blank, such as `[DATE]`, goes in as that text. Codes in the prompt itself still work. In the app, codes in a default or a choice it offers work too; in the browser extension without the app they go in as text, as before.
- The characters U+FDD0 to U+FDDB, which are reserved and have no meaning in text, are dropped from text that comes from outside a prompt.
- Export prompts dates a prompt whose last edit is not known as 1 January 2000, so that an import adds it where it is missing and never replaces a newer one.

### Files

| Platform | Files |
| --- | --- |
| macOS (Apple Silicon) | `PromptPro_1.1.20_aarch64.dmg`, `PromptPro_1.1.20_aarch64.app.zip`, `promptpro-host-1.1.20-macos-aarch64` |
| Linux (x86_64) | `prompt-pro_1.1.20_amd64.deb`, `prompt-pro_1.1.20_amd64.AppImage` |
| Browser extension | `promptpro-extension-1.1.20.zip` (Chrome: **Load unpacked**; Firefox: temporary add-on) |

`promptpro-cli` is inside the app zip, the disk image and the Linux files; it is not a separate download. No Windows files are attached to this release (see Known gaps). The [install page](docs/manual/install.md) has the steps for each file.

### How the files are built

The v1.1.20 files were built by hand on 2026-12-27 on an Apple Silicon Mac running macOS 26.7.3, from commit `f764baa` of the development history. That history is not published: this repository's 1.1.20 commit is the tree of that commit with these release notes and the test that checks them added. No hosted build exists for this release.

- macOS: `ci/macos/release.sh`, which runs `npm ci` and `npm run build:macos` (Tauri CLI 1.6.3) in a clean copy of the commit, with the Developer ID Application certificate of team `74P86QE43S` and an App Store Connect API key. Tauri signs every program and the bundle with the hardened runtime and a secure timestamp, has Apple notarize the app and staples the ticket to it before it makes the disk image; the script then signs, notarizes and staples the disk image and notarizes the helper.
- Linux: `ci/linux/release.sh`, which builds both files from the commit in a `linux/amd64` Ubuntu 22.04 container (Docker 29.10.1, emulated on the Mac) and starts each on a clean Ubuntu 22.04 before it prints their sums.
- The extension zip is the `chrome-extension` folder of the commit.

To check the files:

```bash
gh release download v1.1.20 --repo jacob-adm/promptpro && shasum -a 256 -c SHA256SUMS.txt
```

On a Mac, `spctl -a -vv -t open --context context:primary-signature PromptPro_1.1.20_aarch64.dmg` also shows that Apple notarized the disk image.

| File | SHA-256 |
| --- | --- |
| `PromptPro_1.1.20_aarch64.dmg` | `db765bedd03d7219bab20f9eafb9ec62dedc2168197c60ea743af143f7d72380` |
| `PromptPro_1.1.20_aarch64.app.zip` | `64703ca38dbec74d8d92fd3a8ca098c87c49e6cc023f5c49309c5a1fa801475c` |
| `promptpro-host-1.1.20-macos-aarch64` | `1a71bdf1dbcfaac264dc0af4e73b54f4d9a4f0a25b6519364455f8c62917b58f` |
| `prompt-pro_1.1.20_amd64.deb` | `1f1c7716eb7f7c25c7e9e0c249aab415d7ba7f225f141dc9e94d7d7be9aaf3c6` |
| `prompt-pro_1.1.20_amd64.AppImage` | `9f5e3c8ce1ba521490454d28f70840054c9f8fcfeb3ae09d1f08aca6e110d516` |
| `promptpro-extension-1.1.20.zip` | `2f6047a6db9052eb0b19c596dde93361e24d8d78faea6c3050b3baf34dc9cd82` |

### Verification

On 2026-12-27, and on 2026-12-30 for macOS, by the gates in [docs/RELEASE_CHECKLIST.md](docs/RELEASE_CHECKLIST.md), all on commit `f764baa`:

- `ci/linux/run.sh` passed: 323 Rust and 658 frontend tests, and the `.deb` installed and started on a clean Ubuntu 22.04.
- `ci/e2e/run.sh` passed 111 of 111 workflow checks on the first run.
- `ci/windows/run.sh` passed: the Windows build compiles and its Rust tests pass under Wine; the app is not started. The emulator crashed in three tests of the model comparison, and each passed when the gate ran it again, one of them on its third run.
- `ci/macos/run.sh` passed 38 of 39 checks on the real macOS app. In the other one (W-108) the test browser did not load the extension within 30 seconds, with the computer under heavy load; run again by itself on the same build, it passed. Closing the main window with Command+W was also tried 10 times on the release app itself, and it kept running each time.

The developer tools tab is checked on pages with one planted fault each and on sound pages, in Chromium on Linux (W-140) and in Firefox and Google Chrome on macOS (W-141). The pages were written together with the tab's rules, so they say little about other websites. Recorded steps are checked there too, with real clicks and typing, over two pages.

Gatekeeper (`spctl`) accepts the app unpacked from the release zip and the release disk image, each as `source=Notarized Developer ID`, and `xcrun stapler validate` passes on both. Apple's notary service accepted the app, the disk image and the helper. `promptpro-cli` inside the zipped app reports 1.1.20.

### Checked on

- macOS 26.7.3, Apple Silicon, 2026-12-30: the automated gates and the signature checks above.
- Ubuntu 22.04 (in a container with a virtual display), 2026-12-27: the automated gates above. The x86_64 release files, emulated: the `.deb` installed with `apt` and started; the AppImage's contents, unpacked from the release file, started next to a desktop's font and graphics libraries.
- The hand checks in sections 2 to 4 of the release checklist were not run for 1.1.20, and the release's download had not been opened by hand when these notes were written.

### Known gaps

- **The macOS gate** did not pass all 39 checks in one run: one failed under heavy load and passed when it was run again by itself (see Verification).
- **Text you save as a prompt** is part of that prompt from then on: a code in it, such as `[CLIPBOARD]`, acts when you use it.
- **Brackets and filters:** when the clipboard holds both text from outside and brackets that the prompt added to it, a filter that searches for brackets finds only the outside ones.
- **The clip queue hotkey:** if notifications are off for PromptPro, the clip is added without any sign outside the app. The look of the notification was not checked on each system.
- **Saving a selection from other apps:** the tests call the same code as the menu item; the item was chosen from the menu in iTerm2 and Terminator with 1.1.19, not again with 1.1.20, and not in Terminal. What happens on macOS when PromptPro is not running was not checked. With the AppImage, the Terminator item works only after you link `promptpro-cli` into a folder on your `PATH`.
- **The shared theme:** the app looks for a change every 3 seconds, and only while its window is visible. An open side panel or developer tools tab takes over the app's theme when you move the pointer to it or click in it. A theme chosen in the extension while the library cannot be reached is sent later and then replaces the app's. The light side panel was not looked at in Firefox.
- **Keyboard focus on Linux** was tested with X11 and the openbox window manager, not with GNOME, KDE or Wayland.
- **The developer tools tab, limits:** frames from other sites cannot be read. Chrome does not record errors inside embedded frames of the same site. Firefox does not say why a request got no answer and does not report layout jumps, and there the tab can lose its connection after several page changes. A recording leaves out steps inside embedded frames, hovering and scrolling, and can miss errors in the first moment after a page opens. When a step leads to another site, that step can be missing, and the recorded steps, without what was typed, can stay in the tab's session storage until the tab is closed.
- **The developer tools tab, not tried:** the reload fixes of 1.1.19 in Firefox; Brave and Edge; and Chrome or Firefox on a real Linux desktop.
- **`parse5`,** used only by the tests, has a published advisory; the fix needs a larger update of the test tools.
- **Clips in a prompt:** taking clips from the queue is tested through the Command Deck's copy. A hotkey, the menu bar menu and a prompt's Copy button use the same code but were not tried with clips. A pinned clip number that does not exist gives nothing, without a message. A value with two filters gets neither. The browser extension does not use the app's queue, and counts its own clips from 0.
- **The browser extension, checked in Chromium and not in Firefox:** empty blanks, codes in an answer, and Export prompts.
- **Export prompts:** a favorite set without the app does not count as an edit, so importing again does not carry it to a library that already has the prompt.
- **Blanks in the browser extension without the app:** a blank written with a default or choices, such as `{{tone=formal}}` or `{{length:short|long}}`, is asked for but not filled: the code itself goes into the page. Use `{{tone}}` there, or connect the app. A code in the default or a choice of a `[PROMPT]` or `[PROMPTOPTIONS]` blank goes in as text.
- **File prompts in the browser extension's picker on a page:** the picker does not say that a prompt which reads or writes files still needs your permission in the app; it inserts the preview. The side panel does say it. This was read in the code, not tried.
- **Typing while a save is running:** what you type between pressing Save and the end of the save, normally a few milliseconds, is lost.
- **Closing the window on Windows:** an opened-again window has its normal size by the same code; it was not looked at there.
- **Comparing on models not tried for real:** llama.cpp, Jan and vLLM, and every paid service except OpenRouter, were tested only against a stand-in. The real services were reached with an invalid key, and each refused it.
- **Keys** were saved, replaced and removed for real in the macOS keychain only, not on Linux or Windows.
- **Picking after inputs from a pipe** was tried by hand on macOS only and has no automated test.
- **An answer can give its prompt away,** for example by its length or language, even though the prompt is not named.
- **Signing, checked by hand:** whether `promptpro-cli` started from a terminal runs before the downloaded app has been opened once was not checked; the manual still says to open the app first.
- **The command line program** has not been run on Linux outside a container, and not on Windows. Over MCP, the prompts were checked with test clients and in Claude Code; not in each app the manual names.
- **Hand checks not run for 1.1.20:** on macOS, inserting with Accessibility allowed in an installed copy (W-52), the Deck's shortcut over another app, a prompt hotkey with blanks, the rest of the menu bar menu (W-84) and opening a prompt in an external editor (W-12); on Linux, inserting into another app (W-52), the tray menu (W-84) and the external editor (W-12); the extension's keyboard commands (W-107); Brave and Edge.
- **Tooltips** outside the prompt editor were checked by unit tests and the end-to-end workflows, not looked at by hand.
- **Pausing at the moment a filter is saved:** a pause from the menu in the instant the Inbox is saving a filter can still be undone by that save.
- **Restoring a backup** was not tried on macOS, and undoing a restore has no test.
- **Menu bar icon on a light menu bar** was not looked at; a template image follows the menu bar's colour.
- **Linux:** the files have not been run on a real x86_64 computer or in a desktop session (X11 or Wayland), only emulated in containers. The `.AppImage` was not executed as a file: its contents were unpacked from it and started. An AppImage relies on the font and graphics libraries of a desktop system, and on FUSE to run directly. The Linux files are not signed; check them against the sums above.
- **Windows:** no Windows files. The app compiles for Windows and its Rust tests pass under Wine, but it has never been started on Windows.
- **Firefox:** temporary add-on only until a signed listing exists. Chrome: not on the Chrome Web Store.
- No auto-update, and no Intel macOS build.

## v1.1.19 (2026-12-25)

1.1.19 closes the gap that 1.1.18 left: codes inside the clipboard, the selected text, a page's title or address, or a loaded file can no longer act. It also adds a hotkey for the clip queue, a way to save selected text from other apps, and a light theme for the browser extension's side panel. Use it instead of any earlier version.

### What's new since v1.1.18

- **Security fix: text from outside a prompt is only text.** The clipboard, the selected text, a page's title and address, `[CLIPBOARDFROMFILE]` and clips named by number now go in exactly as they are. Before, a code inside such text could still put the selected text, the clipboard, another clip, the date or an answer you filled in into the result. It could not read or write files in 1.1.18. The browser extension does the same when the app is not running.
- **New: a hotkey that adds the clipboard to the [clip queue](docs/manual/clip-queue.md#add-clips-with-a-hotkey),** from any app. It is off until you set it in **Settings**, under **Shortcuts**. Text that looks like a secret is not added, and a notification says how many clips the queue holds. The queue now also survives closing the main window; quitting PromptPro still empties it.
- **New: [save selected text as a prompt](docs/manual/open.md) from other apps.** On macOS, **Services > PromptPro: Save Selection as Prompt** in apps with a Services menu, such as Terminal. On Linux, the same item in Terminator's right-click menu, after you turn the plugin on once. Text that looks like a secret is not saved.
- **New: a light theme for the [side panel](docs/manual/browser-extension.md#side-panel),** and one setting for the app, the side panel and the developer tools tab: choose light or dark in one and the others follow. Sharing it with the app needs both at 1.1.19. Until you choose, the side panel, which was always dark, follows the browser; the app and the developer tools tab follow their surroundings as before. A theme you already chose in the app is used in all three.
- **In the app, the clip codes now use the clip queue.** `{{clip:1}}` is the clip pasted next, `{{clip:2}}` the one after, and 0 is the clipboard. `[POPFIRST]`, `[POPLAST]`, `[TOCLIPBOARD]`, `[MOVECLIP]`, `[DELETECLIP]` and `[POPUPITEM]` use the queue too, and `[PINNEDITEM=0]` inserts the newest clip on the **Pinned** tab.
- **New manual page: [Codes and filters](docs/manual/codes.md),** with an example of most codes and filters.
- **Fix: on Linux with X11, the Command Deck and the form of a prompt hotkey take the keyboard.** What you typed could go into the app behind.
- **Fixes in the [browser extension](docs/manual/browser-extension.md):** the side panel keeps showing your whole library after a category or a search, shows prompts saved from a terminal without a refresh, and says when **Grab Clip** refused a secret. After a reload, **Check again** in the developer tools tab no longer lists a repaired request as a likely cause.
- **Fix:** recording a hotkey with K no longer opens the command palette.

### Changes to know about

- A code inside copied or selected text, such as `[DATE]`, stays as written.
- `[POPFIRST]` and `[POPLAST]` now take a clip off the queue. They used the clipboard's text before.
- In the app, a prompt that inserts a clip the queue does not have is not used, and a message says what is missing. A `{{#split clip:2}}` loop is the exception: without that clip it uses the clipboard.
- The Clip queue page and the command palette number clips in the order they are pasted. With **Oldest first** they counted from the other end, so in the palette **1** now copies the clip pasted next, not the newest one.
- On the [command line](docs/manual/command-line.md#fill-a-prompt) and over MCP, `{{clip:1}}` and `[CLIPBOARD(1)]` now take the clips you give, or the piped text. If the prompt names a clip you did not give, the command stops and says so; before, that place stayed empty.
- A `$` in the replacement of `[CLIPBOARDFIND]` is only a dollar sign: `$5` no longer disappears, and `$0` no longer repeats the found text.
- The editor no longer offers `[JS]`, `[SELECTALL]`, `[CLEARREMOVED]` and `[DISABLEMONITORING]`, which never did what they said. Prompts that hold them behave as before.

### Files

| Platform | Files |
| --- | --- |
| macOS (Apple Silicon) | `PromptPro_1.1.19_aarch64.dmg`, `PromptPro_1.1.19_aarch64.app.zip`, `promptpro-host-1.1.19-macos-aarch64` |
| Linux (x86_64) | `prompt-pro_1.1.19_amd64.deb`, `prompt-pro_1.1.19_amd64.AppImage` |
| Browser extension | `promptpro-extension-1.1.19.zip` (Chrome: **Load unpacked**; Firefox: temporary add-on) |

`promptpro-cli` is inside the app zip, the disk image and the Linux files; it is not a separate download. No Windows files are attached to this release (see Known gaps). The [install page](docs/manual/install.md) has the steps for each file.

### How the files are built

The v1.1.19 files were built by hand on 2026-12-25 on an Apple Silicon Mac running macOS 26.7.3, from commit `8f88d82` of the development history. That history is not published: this repository's 1.1.19 commit is the tree of that commit with these release notes, the test that checks them and one corrected paragraph in the manual added. No hosted build exists for this release.

- macOS: `ci/macos/release.sh`, which runs `npm ci` and `npm run build:macos` (Tauri CLI 1.6.3) in a clean copy of the commit, with the Developer ID Application certificate of team `74P86QE43S` and an App Store Connect API key. Tauri signs every program and the bundle with the hardened runtime and a secure timestamp, has Apple notarize the app and staples the ticket to it before it makes the disk image; the script then signs, notarizes and staples the disk image and notarizes the helper.
- Linux: `ci/linux/release.sh`, which builds both files from the commit in a `linux/amd64` Ubuntu 22.04 container (Docker 29.10.1, emulated on the Mac) and starts each on a clean Ubuntu 22.04 before it prints their sums.
- The extension zip is the `chrome-extension` folder of the commit.

To check the files:

```bash
gh release download v1.1.19 --repo jacob-adm/promptpro && shasum -a 256 -c SHA256SUMS.txt
```

On a Mac, `spctl -a -vv -t open --context context:primary-signature PromptPro_1.1.19_aarch64.dmg` also shows that Apple notarized the disk image.

| File | SHA-256 |
| --- | --- |
| `PromptPro_1.1.19_aarch64.dmg` | `83cbc34bb2d989078433eaf7df0b17ac9397925748872d4ccc5c801afeb5d9bb` |
| `PromptPro_1.1.19_aarch64.app.zip` | `8573240abb70510573fbadfbfbc558eb96a5eceb2c41c1574fc7caba7a63fa05` |
| `promptpro-host-1.1.19-macos-aarch64` | `96de1b827c5d863c14ae21ea8409e8f2d78a3f3103e180289b6044f1fdfc9425` |
| `prompt-pro_1.1.19_amd64.deb` | `212f4f7665e7d4c66aa184c9d6dffe408fa24db60a7ddbcea2f608e0ffe90206` |
| `prompt-pro_1.1.19_amd64.AppImage` | `f1df1bcf88076bb1724819c261e6884daf263a58cf321996dce5870e066d5d7a` |
| `promptpro-extension-1.1.19.zip` | `f8704243255f8fc598fefeb8e021b7ac33e19008557b480c5a6e3cf5348b1b5e` |

### Verification

On 2026-12-25, by the gates in [docs/RELEASE_CHECKLIST.md](docs/RELEASE_CHECKLIST.md), all on commit `8f88d82`:

- `ci/linux/run.sh` passed: 314 Rust and 625 frontend tests, and the `.deb` installed and started on a clean Ubuntu 22.04.
- `ci/e2e/run.sh` passed 109 of 109 workflow checks. The security fix is checked by Rust and frontend tests, which fail on the code before it, not by these.
- `ci/windows/run.sh` passed: the Windows build compiles and its Rust tests pass under Wine; the app is not started. The emulator crashed in three tests of the model comparison, and each passed when the gate ran it again, one of them on its fourth run.
- `ci/macos/run.sh` passed 36 of 36 checks on the real macOS app, on the first run.

The developer tools tab is checked on pages with one planted fault each and on sound pages, in Chromium on Linux (W-140) and in Firefox and Google Chrome on macOS (W-141). The pages were written together with the tab's rules, so they say little about other websites. Recorded steps are checked there too, with real clicks and typing, over two pages.

Gatekeeper (`spctl`) accepts the app unpacked from the release zip and the release disk image, each as `source=Notarized Developer ID`, and `xcrun stapler validate` passes on both. Apple's notary service accepted the app, the disk image and the helper. `promptpro-cli` inside the zipped app reports 1.1.19.

### Checked on

- macOS 26.7.3, Apple Silicon, 2026-12-25: the automated gates and the signature checks above.
- Ubuntu 22.04 (in a container with a virtual display), 2026-12-25: the automated gates above. The x86_64 release files, emulated: the `.deb` installed with `apt` and started; the AppImage's contents, unpacked from the release file, started next to a desktop's font and graphics libraries.
- The hand checks in sections 2 to 4 of the release checklist were not run for 1.1.19, and the release's download had not been opened by hand when these notes were written.

### Known gaps

- **Text you paste into a blank, or save as a prompt,** counts as part of the prompt: a code in it, such as `[CLIPBOARD]`, can still act.
- **Brackets and filters:** when the clipboard holds both text from outside and brackets that the prompt added to it, a filter that searches for brackets finds only the outside ones.
- **The clip queue hotkey:** if notifications are off for PromptPro, the clip is added without any sign outside the app. The look of the notification was not checked on each system.
- **Saving a selection from other apps:** the tests call the same code as the menu item; the item was not chosen by hand in Terminal, iTerm2 or a Terminator window for this release. What happens on macOS when PromptPro is not running was not checked. With the AppImage, the Terminator item works only after you link `promptpro-cli` into a folder on your `PATH`.
- **The shared theme:** the app looks for a change every 3 seconds, and only while its window is visible. An open side panel or developer tools tab takes over the app's theme when you move the pointer to it or click in it. A theme chosen in the extension while the library cannot be reached is sent later and then replaces the app's. The light side panel was not looked at in Firefox.
- **Keyboard focus on Linux** was tested with X11 and the openbox window manager, not with GNOME, KDE or Wayland.
- **The developer tools tab, limits:** frames from other sites cannot be read. Chrome does not record errors inside embedded frames of the same site. Firefox does not say why a request got no answer and does not report layout jumps, and there the tab can lose its connection after several page changes. A recording leaves out steps inside embedded frames, hovering and scrolling, and can miss errors in the first moment after a page opens. When a step leads to another site, that step can be missing, and the recorded steps, without what was typed, can stay in the tab's session storage until the tab is closed.
- **The developer tools tab, not tried:** the reload fixes of this release in Firefox; Brave and Edge; and Chrome or Firefox on a real Linux desktop.
- **`parse5`,** used only by the tests, has a published advisory; the fix needs a larger update of the test tools.
- **Clips in a prompt:** taking clips from the queue is tested through the Command Deck's copy. A hotkey, the menu bar menu and a prompt's Copy button use the same code but were not tried with clips. A pinned clip number that does not exist gives nothing, without a message. A value with two filters gets neither. The browser extension does not use the app's queue, and counts its own clips from 0.
- **Empty blanks in the browser extension** were checked in Chromium, not in Firefox.
- **Comparing on models not tried for real:** llama.cpp, Jan and vLLM, and every paid service except OpenRouter, were tested only against a stand-in. The real services were reached with an invalid key, and each refused it.
- **Keys** were saved, replaced and removed for real in the macOS keychain only, not on Linux or Windows.
- **Picking after inputs from a pipe** was tried by hand on macOS only and has no automated test.
- **An answer can give its prompt away,** for example by its length or language, even though the prompt is not named.
- **Signing, checked by hand:** whether `promptpro-cli` started from a terminal runs before the downloaded app has been opened once was not checked; the manual still says to open the app first.
- **The command line program** has not been run on Linux outside a container, and not on Windows. Over MCP, the prompts were checked with test clients and in Claude Code; not in each app the manual names.
- **Hand checks not run for 1.1.19:** on macOS, inserting with Accessibility allowed in an installed copy (W-52), the Deck's shortcut over another app, a prompt hotkey with blanks, the rest of the menu bar menu (W-84) and opening a prompt in an external editor (W-12); on Linux, inserting into another app (W-52), the tray menu (W-84) and the external editor (W-12); the extension's keyboard commands (W-107); Brave and Edge.
- **Tooltips** outside the prompt editor were checked by unit tests and the end-to-end workflows, not looked at by hand.
- **Pausing at the moment a filter is saved:** a pause from the menu in the instant the Inbox is saving a filter can still be undone by that save.
- **Restoring a backup** was not tried on macOS, and undoing a restore has no test.
- **Menu bar icon on a light menu bar** was not looked at; a template image follows the menu bar's colour.
- **Linux:** the files have not been run on a real x86_64 computer or in a desktop session (X11 or Wayland), only emulated in containers. The `.AppImage` was not executed as a file: its contents were unpacked from it and started. An AppImage relies on the font and graphics libraries of a desktop system, and on FUSE to run directly. The Linux files are not signed; check them against the sums above.
- **Windows:** no Windows files. The app compiles for Windows and its Rust tests pass under Wine, but it has never been started on Windows.
- **Firefox:** temporary add-on only until a signed listing exists. Chrome: not on the Chrome Web Store.
- No auto-update, and no Intel macOS build.

## v1.1.18 (2026-12-24)

1.1.18 fixes a security fault: codes inside a file or a clip that a prompt uses could read and write files. Use it instead of any earlier version.

### What's new since v1.1.17

- **Security fix: codes inside a file or a clip can no longer read or write files.** Text put in by `{{file:...}}`, `[POPUPITEM]`, `[PINNEDITEM]` or `[POPCLIP]` now stays text. In 1.1.1 to 1.1.17, codes inside a file named by `{{file:...}}` were obeyed: a `[TOTEXTFILE]` code in it could write a file in your home folder, and `{{clipboard}}` pulled in the clipboard. A clip put in by `[POPUPITEM]` or `[PINNEDITEM]` could also read a file. The question PromptPro asks before a prompt uses files could not show this. Only prompts with one of these codes were affected, and only when the file or clip held such text.
- **A change to know about:** a blank such as `{{date}}` inside a file put in with `{{file:...}}` is no longer filled in. Prompts included with `{{include:...}}` work as before.
- **New: [command line examples](examples/cli/README.md),** small scripts and prompts to use with `promptpro` in a terminal. They are in the repository, not in the app.

### Files

| Platform | Files |
| --- | --- |
| macOS (Apple Silicon) | `PromptPro_1.1.18_aarch64.dmg`, `PromptPro_1.1.18_aarch64.app.zip`, `promptpro-host-1.1.18-macos-aarch64` |
| Linux (x86_64) | `prompt-pro_1.1.18_amd64.deb`, `prompt-pro_1.1.18_amd64.AppImage` |
| Browser extension | `promptpro-extension-1.1.18.zip` (Chrome: **Load unpacked**; Firefox: temporary add-on) |

`promptpro-cli` is inside the app zip, the disk image and the Linux files; it is not a separate download. No Windows files are attached to this release (see Known gaps). The [install page](docs/manual/install.md) has the steps for each file.

### How the files are built

The v1.1.18 files were built by hand on 2026-12-24 on an Apple Silicon Mac running macOS 26.7.3, from commit `148ebcf` of the development history. That history is not published: this repository's 1.1.18 commit is the tree of that commit with these release notes, the test that checks them, one corrected workflow test and one corrected sentence in the manual added. No hosted build exists for this release.

- macOS: `ci/macos/release.sh`, which runs `npm ci` and `npm run build:macos` (Tauri CLI 1.6.3) in a clean copy of the commit, with the Developer ID Application certificate of team `74P86QE43S` and an App Store Connect API key. Tauri signs every program and the bundle with the hardened runtime and a secure timestamp, has Apple notarize the app and staples the ticket to it before it makes the disk image; the script then signs, notarizes and staples the disk image and notarizes the helper.
- Linux: `ci/linux/release.sh`, which builds both files from the commit in a `linux/amd64` Ubuntu 22.04 container (Docker 29.10.1, emulated on the Mac) and starts each on a clean Ubuntu 22.04 before it prints their sums.
- The extension zip is the `chrome-extension` folder of the commit.

To check the files:

```bash
gh release download v1.1.18 --repo jacob-adm/promptpro && shasum -a 256 -c SHA256SUMS.txt
```

On a Mac, `spctl -a -vv -t open --context context:primary-signature PromptPro_1.1.18_aarch64.dmg` also shows that Apple notarized the disk image.

| File | SHA-256 |
| --- | --- |
| `PromptPro_1.1.18_aarch64.dmg` | `f08519a2ecd9fa2baf887286d7c434fae099df016ccf1e73cb31d4ef14db44e9` |
| `PromptPro_1.1.18_aarch64.app.zip` | `f3fa6d5be7c71511cb9c0c39ef87b6e91fc0451763cc82b55c540a98cdd13c82` |
| `promptpro-host-1.1.18-macos-aarch64` | `ab210aebc7e0f4d516769d759462092e8455eae4a1a1b1b746b64b98f57c7cd9` |
| `prompt-pro_1.1.18_amd64.deb` | `1d37f52ef2d7a023737849a8146413263a9d1b05c79f812aa3c500b3be1de0e7` |
| `prompt-pro_1.1.18_amd64.AppImage` | `1ec5741a23acad0a4a44f798ded6b7850613d67961754a588db82817062a6f72` |
| `promptpro-extension-1.1.18.zip` | `8c14e18d931afe8370046923e9ab83347d542465bacf8cda4528cbde9f99377c` |

### Verification

On 2026-12-24, by the gates in [docs/RELEASE_CHECKLIST.md](docs/RELEASE_CHECKLIST.md):

On commit `148ebcf`; the last workflow run and the macOS run used it with one corrected test file, and the app's own files were the same:

- `ci/linux/run.sh` passed: 291 Rust and 563 frontend tests, and the `.deb` installed and started on a clean Ubuntu 22.04.
- `ci/e2e/run.sh` passed 102 of 102 workflow checks on its third full run. In the first two, one check failed (W-132, restoring a deleted prompt): the test closed the app before the deletion was saved. The test now waits for the save; the app was not changed. The security fix is checked by Rust tests, which fail on 1.1.17's code, not by these.
- `ci/windows/run.sh` passed: the Windows build compiles and its Rust tests pass under Wine; the app is not started. One test crashed Wine and passed when the gate ran it again.
- `ci/macos/run.sh` passed 31 of 31 checks on the real macOS app, on the first run.

The developer tools tab is checked on pages with one planted fault each and on sound pages, in Chromium on Linux (W-140) and in Firefox and Google Chrome on macOS (W-141). The pages were written together with the tab's rules, so they say little about other websites. Recorded steps are checked there too, with real clicks and typing, over two pages.

Gatekeeper (`spctl`) accepts the app unpacked from the release zip and the release disk image, each as `source=Notarized Developer ID`, and `xcrun stapler validate` passes on both. Apple's notary service accepted the app, the disk image and the helper. `promptpro-cli` inside the zipped app reports 1.1.18.

### Checked on

- macOS 26.7.3, Apple Silicon, 2026-12-24: the automated gates and the signature checks above.
- Ubuntu 22.04 (in a container with a virtual display), 2026-12-24: the automated gates above. The x86_64 release files, emulated: the `.deb` installed with `apt` and started; the AppImage's contents, unpacked from the release file, started next to a desktop's font and graphics libraries.
- The hand checks in sections 2 to 4 of the release checklist were not run for 1.1.18, and the release's download had not been opened by hand when these notes were written.

### Known gaps

- **Some text from files and clips can still act as codes:** text loaded with `[CLIPBOARDFROMFILE]`, and clips put in with `{{clip:1}}` or `[CLIPBOARD(1)]`. A code inside can still put the selected text, and in a loop also the date or an answer you filled in, into the result. It cannot read or write files.
- **The developer tools tab, limits:** frames from other sites cannot be read. Chrome does not record errors inside embedded frames of the same site. Firefox does not say why a request got no answer and does not report layout jumps, and there the tab can lose its connection after several page changes. A recording leaves out steps inside embedded frames, hovering and scrolling, and can miss errors in the first moment after a page opens. When a step leads to another site, that step can be missing, and the recorded steps, without what was typed, can stay in the tab's session storage until the tab is closed.
- **The developer tools tab, not tried:** Brave and Edge, and Chrome or Firefox on a real Linux desktop.
- **`parse5`,** used only by the tests, has a published advisory; the fix needs a larger update of the test tools.
- **Clips in a prompt:** taking clips from the queue is tested through the Command Deck's copy. A hotkey, the menu bar menu and a prompt's Copy button use the same code but were not tried with clips. The other queue codes, such as `[CLIPBOARD(1)]` and `[MOVECLIP=0 TO=1]`, do not see the clip queue when a prompt is used from the Command Deck, a hotkey or the menu bar menu. The browser extension does not use the app's queue.
- **Empty blanks in the browser extension** were checked in Chromium, not in Firefox.
- **Comparing on models not tried for real:** llama.cpp, Jan and vLLM, and every paid service except OpenRouter, were tested only against a stand-in. The real services were reached with an invalid key, and each refused it.
- **Keys** were saved, replaced and removed for real in the macOS keychain only, not on Linux or Windows.
- **Picking after inputs from a pipe** was tried by hand on macOS only and has no automated test.
- **An answer can give its prompt away,** for example by its length or language, even though the prompt is not named.
- **Signing, checked by hand:** whether `promptpro-cli` started from a terminal runs before the downloaded app has been opened once was not checked; the manual still says to open the app first.
- **The command line program** has not been run on Linux outside a container, and not on Windows. Over MCP, the prompts were checked with test clients and in Claude Code; not in each app the manual names.
- **Hand checks not run for 1.1.18:** on macOS, inserting with Accessibility allowed in an installed copy (W-52), the Deck's shortcut over another app, a prompt hotkey with blanks, the rest of the menu bar menu (W-84) and opening a prompt in an external editor (W-12); on Linux, inserting into another app (W-52), the tray menu (W-84) and the external editor (W-12); the extension's keyboard commands (W-107); Brave and Edge.
- **Tooltips** outside the prompt editor were checked by unit tests and the end-to-end workflows, not looked at by hand.
- **Pausing at the moment a filter is saved:** a pause from the menu in the instant the Inbox is saving a filter can still be undone by that save.
- **Restoring a backup** was not tried on macOS, and undoing a restore has no test.
- **Menu bar icon on a light menu bar** was not looked at; a template image follows the menu bar's colour.
- **Linux:** the files have not been run on a real x86_64 computer or in a desktop session (X11 or Wayland), only emulated in containers. The `.AppImage` was not executed as a file: its contents were unpacked from it and started. An AppImage relies on the font and graphics libraries of a desktop system, and on FUSE to run directly. The Linux files are not signed; check them against the sums above.
- **Windows:** no Windows files. The app compiles for Windows and its Rust tests pass under Wine, but it has never been started on Windows.
- **Firefox:** temporary add-on only until a signed listing exists. Chrome: not on the Chrome Web Store.
- No auto-update, and no Intel macOS build.

## v1.1.17 (2026-12-23)

1.1.17 makes `[POPCLIP]` take clips from the clip queue, and stops the browser extension from inserting a prompt with an empty blank. Use it instead of 1.1.16.

### What's new since v1.1.16

- **Fix: `[POPCLIP]` and `{{popclip}}` take the next clips of the [clip queue](docs/manual/clip-queue.md#use-clips-in-a-prompt).** Until now the first one got the text on the clipboard and the others stayed blank. Clips leave the queue once the text is inserted or copied. A clip goes in as it is; codes inside it are not filled in.
- **With too few clips the prompt is not used,** and the message says how many it takes and how many there are. This includes an empty queue: `[POPCLIP]` no longer takes the clipboard's text. For that, write `[CLIPBOARD]`.
- **Clips on the [command line](docs/manual/command-line.md#fill-a-prompt):** `promptpro use` takes `--clip FILE` once for each `[POPCLIP]`, in order. The MCP tool `use_prompt` takes a list, `clips`.
- **Fix: blanks in the [browser extension](docs/manual/browser-extension.md).** In the in-page picker and the side panel, a choice now starts on its first option, and nothing is inserted or copied while a blank with no default is empty.

### Files

| Platform | Files |
| --- | --- |
| macOS (Apple Silicon) | `PromptPro_1.1.17_aarch64.dmg`, `PromptPro_1.1.17_aarch64.app.zip`, `promptpro-host-1.1.17-macos-aarch64` |
| Linux (x86_64) | `prompt-pro_1.1.17_amd64.deb`, `prompt-pro_1.1.17_amd64.AppImage` |
| Browser extension | `promptpro-extension-1.1.17.zip` (Chrome: **Load unpacked**; Firefox: temporary add-on) |

`promptpro-cli` is inside the app zip, the disk image and the Linux files; it is not a separate download. No Windows files are attached to this release (see Known gaps). The [install page](docs/manual/install.md) has the steps for each file.

### How the files are built

The v1.1.17 files were built by hand on 2026-12-23 on an Apple Silicon Mac running macOS 26.7.3, from commit `7d40285` of the development history. That history is not published: this repository's 1.1.17 commit is the tree of that commit with these release notes and the test that checks them added. No hosted build exists for this release.

- macOS: `ci/macos/release.sh`, which runs `npm ci` and `npm run build:macos` (Tauri CLI 1.6.3) in a clean copy of the commit, with the Developer ID Application certificate of team `74P86QE43S` and an App Store Connect API key. Tauri signs every program and the bundle with the hardened runtime and a secure timestamp, has Apple notarize the app and staples the ticket to it before it makes the disk image; the script then signs, notarizes and staples the disk image and notarizes the helper.
- Linux: `ci/linux/release.sh`, which builds both files from the commit in a `linux/amd64` Ubuntu 22.04 container (Docker 29.10.1, emulated on the Mac) and starts each on a clean Ubuntu 22.04 before it prints their sums.
- The extension zip is the `chrome-extension` folder of the commit.

To check the files:

```bash
gh release download v1.1.17 --repo jacob-adm/promptpro && shasum -a 256 -c SHA256SUMS.txt
```

On a Mac, `spctl -a -vv -t open --context context:primary-signature PromptPro_1.1.17_aarch64.dmg` also shows that Apple notarized the disk image.

| File | SHA-256 |
| --- | --- |
| `PromptPro_1.1.17_aarch64.dmg` | `fb14bbbdee65776d8da8f786dcabb15fe473da6972532c93501bee90c402a0c5` |
| `PromptPro_1.1.17_aarch64.app.zip` | `ff5648fde458085eda5276d127102ac29871d42dbc8baf500321075e48e39703` |
| `promptpro-host-1.1.17-macos-aarch64` | `e0f813c4af39f78f410594edb3fe0c544df022f8addd71c686653409a2ce3fc4` |
| `prompt-pro_1.1.17_amd64.deb` | `a2ec8ad9b15eac600a7223683506fc849ef061a74355073aba11b3d808edb44d` |
| `prompt-pro_1.1.17_amd64.AppImage` | `c457f15e83990f944cda329637b22b092062f607c3672ed8950a5f5a890ae89e` |
| `promptpro-extension-1.1.17.zip` | `d563bdd0b30bceeefe19b31d8cd8d5c9f005ebb6066b48d2679be127ef281d8c` |

### Verification

On 2026-12-23, by the gates in [docs/RELEASE_CHECKLIST.md](docs/RELEASE_CHECKLIST.md):

All on commit `7d40285`:

- `ci/linux/run.sh` passed: 279 Rust and 554 frontend tests, and the `.deb` installed and started on a clean Ubuntu 22.04.
- `ci/e2e/run.sh` passed 102 of 102 workflow checks. They include a prompt taking two clips from the queue, one refused for too few clips, clips given as files on the command line, and empty blanks in the picker and the side panel.
- `ci/windows/run.sh` passed: the Windows build compiles and its Rust tests pass under Wine; the app is not started.
- `ci/macos/run.sh` passed 31 of 31 checks on the real macOS app, on the first run.

The developer tools tab is checked on pages with one planted fault each and on sound pages, in Chromium on Linux (W-140) and in Firefox and Google Chrome on macOS (W-141). The pages were written together with the tab's rules, so they say little about other websites. Recorded steps are checked there too, with real clicks and typing, over two pages.

Gatekeeper (`spctl`) accepts the app unpacked from the release zip and the release disk image, each as `source=Notarized Developer ID`, and `xcrun stapler validate` passes on both. Apple's notary service accepted the app, the disk image and the helper. `promptpro-cli` inside the zipped app reports 1.1.17.

### Checked on

- macOS 26.7.3, Apple Silicon, 2026-12-23: the automated gates and the signature checks above.
- Ubuntu 22.04 (in a container with a virtual display), 2026-12-23: the automated gates above. The x86_64 release files, emulated: the `.deb` installed with `apt` and started; the AppImage's contents, unpacked from the release file, started next to a desktop's font and graphics libraries.
- The hand checks in sections 2 to 4 of the release checklist were not run for 1.1.17, and the release's download had not been opened by hand when these notes were written.

### Known gaps

- **The developer tools tab, limits:** frames from other sites cannot be read. Chrome does not record errors inside embedded frames of the same site. Firefox does not say why a request got no answer and does not report layout jumps, and there the tab can lose its connection after several page changes. A recording leaves out steps inside embedded frames, hovering and scrolling, and can miss errors in the first moment after a page opens. When a step leads to another site, that step can be missing, and the recorded steps, without what was typed, can stay in the tab's session storage until the tab is closed.
- **The developer tools tab, not tried:** Brave and Edge, and Chrome or Firefox on a real Linux desktop.
- **`parse5`,** used only by the tests, has a published advisory; the fix needs a larger update of the test tools.
- **Clips in a prompt:** taking clips from the queue is tested through the Command Deck's copy. A hotkey, the menu bar menu and a prompt's Copy button use the same code but were not tried with clips. The other queue codes, such as `[CLIPBOARD(1)]` and `[MOVECLIP=0 TO=1]`, do not see the clip queue when a prompt is used from the Command Deck, a hotkey or the menu bar menu. The browser extension does not use the app's queue.
- **Empty blanks in the browser extension** were checked in Chromium, not in Firefox.
- **Comparing on models not tried for real:** llama.cpp, Jan and vLLM, and every paid service except OpenRouter, were tested only against a stand-in. The real services were reached with an invalid key, and each refused it.
- **Keys** were saved, replaced and removed for real in the macOS keychain only, not on Linux or Windows.
- **Picking after inputs from a pipe** was tried by hand on macOS only and has no automated test.
- **An answer can give its prompt away,** for example by its length or language, even though the prompt is not named.
- **Signing, checked by hand:** whether `promptpro-cli` started from a terminal runs before the downloaded app has been opened once was not checked; the manual still says to open the app first.
- **The command line program** has not been run on Linux outside a container, and not on Windows. Over MCP, the prompts were checked with test clients and in Claude Code; not in each app the manual names.
- **Hand checks not run for 1.1.17:** on macOS, inserting with Accessibility allowed in an installed copy (W-52), the Deck's shortcut over another app, a prompt hotkey with blanks, the rest of the menu bar menu (W-84) and opening a prompt in an external editor (W-12); on Linux, inserting into another app (W-52), the tray menu (W-84) and the external editor (W-12); the extension's keyboard commands (W-107); Brave and Edge.
- **Tooltips** outside the prompt editor were checked by unit tests and the end-to-end workflows, not looked at by hand.
- **Pausing at the moment a filter is saved:** a pause from the menu in the instant the Inbox is saving a filter can still be undone by that save.
- **Restoring a backup** was not tried on macOS, and undoing a restore has no test.
- **Menu bar icon on a light menu bar** was not looked at; a template image follows the menu bar's colour.
- **Linux:** the files have not been run on a real x86_64 computer or in a desktop session (X11 or Wayland), only emulated in containers. The `.AppImage` was not executed as a file: its contents were unpacked from it and started. An AppImage relies on the font and graphics libraries of a desktop system, and on FUSE to run directly. The Linux files are not signed; check them against the sums above.
- **Windows:** no Windows files. The app compiles for Windows and its Rust tests pass under Wine, but it has never been started on Windows.
- **Firefox:** temporary add-on only until a signed listing exists. Chrome: not on the Chrome Web Store.
- No auto-update, and no Intel macOS build.

## v1.1.16 (2026-12-23)

1.1.16 lets the developer tools tab write down the steps that lead to a fault, and lists two kinds of false alarm less. It also stops asking for blanks that are not blanks in prompts with loops. Use it instead of 1.1.15.

### What's new since v1.1.15

- **[Record steps](docs/manual/browser-extension.md#developer-tools-tab), in Chrome and Firefox.** Choose it in the PromptPro tab, do the steps on the page and choose **Stop recording**. The report then starts with the steps to reproduce, with each failed request or error under the step it came after. A recording goes on from page to page and does not load the page again.
- **What you type is not recorded,** nor what you choose in a form's own lists. What you click is named by its visible text, so read the report before you share it. Steps inside embedded frames are not recorded.
- **Check again** after a recording asks you to repeat the steps, then says what is fixed, gone or still there. If the steps were not all repeated, it does not call an error gone.
- **Fewer false alarms.** A control that something covers only while the page settles is no longer listed, nor is a button without a size whose text or surrounding cell takes the clicks. Both came up on real sites in the 1.1.15 measurement; that measurement was not repeated for this release.
- **Fix: prompts with loops** asked for `item`, `index` and other words of the loop as if they were blanks to fill in.

### Files

| Platform | Files |
| --- | --- |
| macOS (Apple Silicon) | `PromptPro_1.1.16_aarch64.dmg`, `PromptPro_1.1.16_aarch64.app.zip`, `promptpro-host-1.1.16-macos-aarch64` |
| Linux (x86_64) | `prompt-pro_1.1.16_amd64.deb`, `prompt-pro_1.1.16_amd64.AppImage` |
| Browser extension | `promptpro-extension-1.1.16.zip` (Chrome: **Load unpacked**; Firefox: temporary add-on) |

`promptpro-cli` is inside the app zip, the disk image and the Linux files; it is not a separate download. No Windows files are attached to this release (see Known gaps). The [install page](docs/manual/install.md) has the steps for each file.

### How the files are built

The v1.1.16 files were built by hand on 2026-12-23 on an Apple Silicon Mac running macOS 26.7.3, from commit `a825f8b` of the development history. That history is not published: this repository's 1.1.16 commit is the tree of that commit with these release notes and the test that checks them added. No hosted build exists for this release.

- macOS: `ci/macos/release.sh`, which runs `npm ci` and `npm run build:macos` (Tauri CLI 1.6.3) in a clean copy of the commit, with the Developer ID Application certificate of team `74P86QE43S` and an App Store Connect API key. Tauri signs every program and the bundle with the hardened runtime and a secure timestamp, has Apple notarize the app and staples the ticket to it before it makes the disk image; the script then signs, notarizes and staples the disk image and notarizes the helper.
- Linux: `ci/linux/release.sh`, which builds both files from the commit in a `linux/amd64` Ubuntu 22.04 container (Docker 29.10.1, emulated on the Mac) and starts each on a clean Ubuntu 22.04 before it prints their sums.
- The extension zip is the `chrome-extension` folder of the commit.

To check the files:

```bash
gh release download v1.1.16 --repo jacob-adm/promptpro && shasum -a 256 -c SHA256SUMS.txt
```

On a Mac, `spctl -a -vv -t open --context context:primary-signature PromptPro_1.1.16_aarch64.dmg` also shows that Apple notarized the disk image.

| File | SHA-256 |
| --- | --- |
| `PromptPro_1.1.16_aarch64.dmg` | `b01a06f40b392ae8563377d078e1c0e9a756e8ba83b1f6b4ce41ce224919b020` |
| `PromptPro_1.1.16_aarch64.app.zip` | `15024ef3c2a09bbdd6d69970dead7f34e3a6d97673dc8cc55f834c58b404182b` |
| `promptpro-host-1.1.16-macos-aarch64` | `d97f2732d477d7bc33e279ce8f170fa2d67bc600006fb6bad698bae71aabc7c2` |
| `prompt-pro_1.1.16_amd64.deb` | `485cb2c916cb43c3930b43649d74d2a687cc55b4d0be047d2b4b6b0c1561a632` |
| `prompt-pro_1.1.16_amd64.AppImage` | `7e306379a5b73851f351c30bbc2a2683b8669281b3dc49785f6b1f421acc0ef2` |
| `promptpro-extension-1.1.16.zip` | `7e02f62a383ac4c34d72be862d80bc01e3c7eec1a8b1da77df70e58cc40a3c53` |

### Verification

On 2026-12-23, by the gates in [docs/RELEASE_CHECKLIST.md](docs/RELEASE_CHECKLIST.md):

- `ci/linux/run.sh` on commit `a825f8b` passed: 277 Rust and 551 frontend tests, and the `.deb` installed and started on a clean Ubuntu 22.04.
- `ci/e2e/run.sh` passed 99 of 99 workflow checks, and `ci/windows/run.sh` passed, both on `0f2c904`: the Windows build compiles and its Rust tests pass under Wine; the app is not started. Between `0f2c904` and `a825f8b` only the macOS gate script and one macOS test changed.
- `ci/macos/run.sh` on `a825f8b` passed 31 of 31 checks on the real macOS app. An earlier run on `0f2c904` failed 13: eleven because another PromptPro was open on that Mac, which the gate now refuses, and two because a test expected the old number of parts.

The developer tools tab is checked on pages with one planted fault each and on sound pages, in Chromium on Linux (W-140) and in Firefox and Google Chrome on macOS (W-141). The pages were written together with the tab's rules, so they say little about other websites. Recorded steps are checked there too, with real clicks and typing, over two pages. The two sites that had shown the false alarms fixed here were looked at again in Chrome and Firefox, and neither lists them now.

Gatekeeper (`spctl`) accepts the app unpacked from the release zip and the release disk image, each as `source=Notarized Developer ID`, and `xcrun stapler validate` passes on both. Apple's notary service accepted the app, the disk image and the helper. `promptpro-cli` inside the zipped app reports 1.1.16.

### Checked on

- macOS 26.7.3, Apple Silicon, 2026-12-23: the automated gates and the signature checks above.
- Ubuntu 22.04 (in a container with a virtual display), 2026-12-23: the automated gates above. The x86_64 release files, emulated: the `.deb` installed with `apt` and started; the AppImage's contents, unpacked from the release file, started next to a desktop's font and graphics libraries.
- The hand checks in sections 2 to 4 of the release checklist were not run for 1.1.16, and the release's download had not been opened by hand when these notes were written.

### Known gaps

- **The developer tools tab, limits:** frames from other sites cannot be read. Chrome does not record errors inside embedded frames of the same site. Firefox does not say why a request got no answer and does not report layout jumps, and there the tab can lose its connection after several page changes. A recording leaves out steps inside embedded frames, hovering and scrolling, and can miss errors in the first moment after a page opens. When a step leads to another site, that step can be missing, and the recorded steps, without what was typed, can stay in the tab's session storage until the tab is closed.
- **The developer tools tab, not tried:** Brave and Edge, and Chrome or Firefox on a real Linux desktop.
- **`parse5`,** used only by the tests, has a published advisory; the fix needs a larger update of the test tools.
- **`[POPCLIP]` does not take clips from the clip queue** when a prompt is inserted from the app (found by reading the code): the first one gets the text on the clipboard and the others stay blank. On the command line only one clip can be given.
- **Comparing on models not tried for real:** llama.cpp, Jan and vLLM, and every paid service except OpenRouter, were tested only against a stand-in. The real services were reached with an invalid key, and each refused it.
- **Keys** were saved, replaced and removed for real in the macOS keychain only, not on Linux or Windows.
- **Picking after inputs from a pipe** was tried by hand on macOS only and has no automated test.
- **An answer can give its prompt away,** for example by its length or language, even though the prompt is not named.
- **Signing, checked by hand:** whether `promptpro-cli` started from a terminal runs before the downloaded app has been opened once was not checked; the manual still says to open the app first.
- **The command line program** has not been run on Linux outside a container, and not on Windows. Over MCP, the prompts were checked with test clients and in Claude Code; not in each app the manual names.
- **Hand checks not run for 1.1.16:** on macOS, inserting with Accessibility allowed in an installed copy (W-52), the Deck's shortcut over another app, a prompt hotkey with blanks, the rest of the menu bar menu (W-84) and opening a prompt in an external editor (W-12); on Linux, inserting into another app (W-52), the tray menu (W-84) and the external editor (W-12); the extension's keyboard commands (W-107); Brave and Edge.
- **Tooltips** outside the prompt editor were checked by unit tests and the end-to-end workflows, not looked at by hand.
- **Pausing at the moment a filter is saved:** a pause from the menu in the instant the Inbox is saving a filter can still be undone by that save.
- **Restoring a backup** was not tried on macOS, and undoing a restore has no test.
- **Menu bar icon on a light menu bar** was not looked at; a template image follows the menu bar's colour.
- **Linux:** the files have not been run on a real x86_64 computer or in a desktop session (X11 or Wayland), only emulated in containers. The `.AppImage` was not executed as a file: its contents were unpacked from it and started. An AppImage relies on the font and graphics libraries of a desktop system, and on FUSE to run directly. The Linux files are not signed; check them against the sums above.
- **Windows:** no Windows files. The app compiles for Windows and its Rust tests pass under Wine, but it has never been started on Windows.
- **Firefox:** temporary add-on only until a signed listing exists. Chrome: not on the Chrome Web Store.
- No auto-update, and no Intel macOS build.

## v1.1.15 (2026-12-23)

1.1.15 adds a PromptPro tab to the developer tools of Chrome and Firefox. For testers: it lists what is probably wrong on a page, writes the bug report as a prompt, and tells you after the next build what is fixed. It also empties the editor when you delete the prompt that is open in it. Use it instead of 1.1.14.

### What's new since v1.1.14

- **[Developer tools tab](docs/manual/browser-extension.md#developer-tools-tab).** On any site, **What's wrong here?** lists the likely causes of what you see: failed and slow requests, buttons that something covers, missing or far too large images, broken stored items, cookies the browser refuses, and files a security rule blocks. **Reload and watch** also records errors and scripts that keep the page from responding.
- **The report is written for you.** Tick what belongs in it, read the text, then copy it, save it to your library or put it into one of your own prompts.
- **Check again** compares the page with the first check after a change: fixed, gone, still there, not seen, or new.
- **It sends nothing.** The tab uses fixed rules, calls no AI and makes no request of its own; only **Reload and watch** loads the page again, after asking. Header, form, cookie and posted values are left out, and keys and passwords it recognizes are removed. It cannot recognize every secret: read the text before you share it.
- **A listed cause can be wrong.** On the start pages of 40 ordinary websites, 3 of 23 causes that could be judged in Chrome and 2 of 17 in Firefox were false alarms. The numbers are small, the maker of the tab judged them, and causes that depended on the test's network or could not be decided are not counted. How something looks, such as low contrast, is listed under **Less likely**.
- **Chrome asks for a new permission.** Because of the tab, Chrome says the extension can "Read and change all your data on all websites". It uses that sentence for every extension with a developer tools tab. The [manual](docs/manual/browser-extension.md#developer-tools-tab) says when the tab reads a page.
- **Fix: deleting the prompt that is open** left it in the editor, as if it still existed. The editor is now emptied, and the question before deleting mentions changes you have not saved.
- **Clearer name:** the box under the editor that was called "Live resolved ghost preview" is now **What gets pasted**: the prompt with its blanks filled in.
- **Updated libraries:** `serde_json` 1.0.157 in the app and its helper programs, which fixes three published advisories, one of them a crash on crafted JSON. Whether PromptPro could be made to crash that way was not checked. Two build tools, `cross-spawn` and `minimatch`, were updated too; they are not in the app.

### Files

| Platform | Files |
| --- | --- |
| macOS (Apple Silicon) | `PromptPro_1.1.15_aarch64.dmg`, `PromptPro_1.1.15_aarch64.app.zip`, `promptpro-host-1.1.15-macos-aarch64` |
| Linux (x86_64) | `prompt-pro_1.1.15_amd64.deb`, `prompt-pro_1.1.15_amd64.AppImage` |
| Browser extension | `promptpro-extension-1.1.15.zip` (Chrome: **Load unpacked**; Firefox: temporary add-on) |

`promptpro-cli` is inside the app zip, the disk image and the Linux files; it is not a separate download. No Windows files are attached to this release (see Known gaps). The [install page](docs/manual/install.md) has the steps for each file.

### How the files are built

The v1.1.15 files were built by hand on 2026-12-23 on an Apple Silicon Mac running macOS 26.7.3, from commit `e76e068` of the development history. That history is not published: this repository's 1.1.15 commit is the tree of that commit with these release notes, the test that checks them and one changed workflow test added; none of them changes app code or what goes into a file. No hosted build exists for this release.

- macOS: `ci/macos/release.sh`, which runs `npm ci` and `npm run build:macos` (Tauri CLI 1.6.3) in a clean copy of the commit, with the Developer ID Application certificate of team `74P86QE43S` and an App Store Connect API key. Tauri signs every program and the bundle with the hardened runtime and a secure timestamp, has Apple notarize the app and staples the ticket to it before it makes the disk image; the script then signs, notarizes and staples the disk image and notarizes the helper.
- Linux: `ci/linux/release.sh`, which builds both files from the commit in a `linux/amd64` Ubuntu 22.04 container (Docker 29.10.1, emulated on the Mac) and starts each on a clean Ubuntu 22.04 before it prints their sums.
- The extension zip is the `chrome-extension` folder of the commit.

To check the files:

```bash
gh release download v1.1.15 --repo jacob-adm/promptpro && shasum -a 256 -c SHA256SUMS.txt
```

On a Mac, `spctl -a -vv -t open --context context:primary-signature PromptPro_1.1.15_aarch64.dmg` also shows that Apple notarized the disk image.

| File | SHA-256 |
| --- | --- |
| `PromptPro_1.1.15_aarch64.dmg` | `c5e40a4633e31bf34bc598a258070dbc8a9bfb69c0b44b7f16a66cd6ad9258cc` |
| `PromptPro_1.1.15_aarch64.app.zip` | `125c2f78e228fd93a1f23ae9433bef7eb2926c9bc294215bed490ef124fa3a7e` |
| `promptpro-host-1.1.15-macos-aarch64` | `3d7fb48f335a43b44a49884f531bb0d2be8f85f4e213ec1f13db873d6b6cdc38` |
| `prompt-pro_1.1.15_amd64.deb` | `3ab2439fdaf015806a8c9b8c07399d1f96418001187483cc879d3219505be4f3` |
| `prompt-pro_1.1.15_amd64.AppImage` | `2ebfddc8a964548b5ce070d6ffc983567dea550af0f536b079ecc2f5c8fb1aab` |
| `promptpro-extension-1.1.15.zip` | `1ec26a923b18e8d2c724c878c934a2d009d04f8b6ba366fd599e2492754d8811` |

### Verification

On 2026-12-23, by the gates in [docs/RELEASE_CHECKLIST.md](docs/RELEASE_CHECKLIST.md):

- `ci/linux/run.sh` on commit `e76e068` passed: 276 Rust and 543 frontend tests, and the `.deb` installed and started on a clean Ubuntu 22.04.
- `ci/windows/run.sh` on `e76e068` passed: the Windows build compiles and its Rust tests pass under Wine; the app is not started.
- `ci/e2e/run.sh` passed 98 of 99 workflow checks on `e76e068`. In the text inspector, a warning appeared and moved a button at the moment the test clicked it. The test now waits for the warning. With only that change, commit `a240eb4` passed 99 of 99, none retried.
- `ci/macos/run.sh` on `a240eb4` passed 31 of 31 checks on the real macOS app, on the first run.

The developer tools tab is checked on pages with one planted fault each and on sound pages, in Chromium on Linux (W-140) and in Firefox and Google Chrome on macOS (W-141). The pages were written together with the tab's rules, so they say little about other websites; the 40 ordinary sites above do.

Gatekeeper (`spctl`) accepts the app unpacked from the release zip and the release disk image, each as `source=Notarized Developer ID`, and `xcrun stapler validate` passes on both. Apple's notary service accepted the app, the disk image and the helper. `promptpro-cli` inside the zipped app reports 1.1.15.

### Checked on

- macOS 26.7.3, Apple Silicon, 2026-12-23: the automated gates and the signature checks above.
- Ubuntu 22.04 (in a container with a virtual display), 2026-12-23: the automated gates above. The x86_64 release files, emulated: the `.deb` installed with `apt` and started; the AppImage's contents, unpacked from the release file, started next to a desktop's font and graphics libraries.
- The hand checks in sections 2 to 4 of the release checklist were not run for 1.1.15, and the release's download had not been opened by hand when these notes were written.

### Known gaps

- **The developer tools tab, limits:** frames from other sites cannot be read. Chrome does not record errors inside embedded frames of the same site. Firefox does not say why a request got no answer and does not report layout jumps, and there the tab can lose its connection after several page changes. A button that is covered only for a moment, or a control without a size of its own, can be listed wrongly.
- **The developer tools tab, not tried:** Brave and Edge, and Chrome or Firefox on a real Linux desktop.
- **`parse5`,** used only by the tests, has a published advisory; the fix needs a larger update of the test tools.
- **Comparing on models not tried for real:** llama.cpp, Jan and vLLM, and every paid service except OpenRouter, were tested only against a stand-in. The real services were reached with an invalid key, and each refused it.
- **Keys** were saved, replaced and removed for real in the macOS keychain only, not on Linux or Windows.
- **Picking after inputs from a pipe** was tried by hand on macOS only and has no automated test.
- **An answer can give its prompt away,** for example by its length or language, even though the prompt is not named.
- **Signing, checked by hand:** whether `promptpro-cli` started from a terminal runs before the downloaded app has been opened once was not checked; the manual still says to open the app first.
- **The command line program** has not been run on Linux outside a container, and not on Windows. Over MCP, the prompts were checked with test clients and in Claude Code; not in each app the manual names.
- **Hand checks not run for 1.1.15:** on macOS, inserting with Accessibility allowed in an installed copy (W-52), the Deck's shortcut over another app, a prompt hotkey with blanks, the rest of the menu bar menu (W-84) and opening a prompt in an external editor (W-12); on Linux, inserting into another app (W-52), the tray menu (W-84) and the external editor (W-12); the extension's keyboard commands (W-107); Brave and Edge.
- **Tooltips** outside the prompt editor were checked by unit tests and the end-to-end workflows, not looked at by hand.
- **Pausing at the moment a filter is saved:** a pause from the menu in the instant the Inbox is saving a filter can still be undone by that save.
- **Restoring a backup** was not tried on macOS, and undoing a restore has no test.
- **Menu bar icon on a light menu bar** was not looked at; a template image follows the menu bar's colour.
- **Linux:** the files have not been run on a real x86_64 computer or in a desktop session (X11 or Wayland), only emulated in containers. The `.AppImage` was not executed as a file: its contents were unpacked from it and started. An AppImage relies on the font and graphics libraries of a desktop system, and on FUSE to run directly. The Linux files are not signed; check them against the sums above.
- **Windows:** no Windows files. The app compiles for Windows and its Rust tests pass under Wine, but it has never been started on Windows.
- **Firefox:** temporary add-on only until a signed listing exists. Chrome: not on the Chrome Web Store.
- No auto-update, and no Intel macOS build.

## v1.1.14 (2026-12-22)

1.1.14 compares two prompts on a real model, local or paid, and tells you whether the difference could be chance. It also brings history, restore, export, import and Tab completion to the command line. The browser extension has a new version number and no other change. Use it instead of 1.1.13.

### What's new since v1.1.13

- **Compare two prompts on a real model.** [`promptpro-cli compare`](docs/manual/command-line.md#compare-two-prompts-on-a-model) gives two prompts, or a prompt and an earlier version of it, the same inputs. You pick the better answers without being told which prompt wrote them. It then says which prompt you preferred, and calls it better only when chance alone would give such a result less than 1 time in 20. That takes at least six inputs.
- **Local models:** Ollama, LM Studio, llama.cpp, Jan, vLLM, any other server with the OpenAI-style chat API, or a program that reads a prompt and prints an answer. Another computer gets your text only with `--allow-remote`.
- **[Paid services](docs/manual/command-line.md#paid-services), with your own key:** Claude, OpenAI, Gemini, Mistral, xAI, Groq, DeepSeek, OpenRouter, Together, Fireworks, Cerebras, Perplexity, Cohere and Hugging Face. The key is kept in the system keychain. It says how many requests it will make and asks before it sends them. A busy service is asked again, up to twice per request.
- **Text that looks like it holds a secret is not sent**, and nothing else in that comparison is either.
- **Many inputs at once:** `--inputs` reads one input per line from a file or a pipe, such as a column copied from a spreadsheet.
- **Pick in the app.** `compare --save` keeps the answers, and the [A/B testing page](docs/manual/libraries-and-ab-testing.md) shows them for picking, in one sitting or several. Saved answers stay in the library, which is not encrypted, and in its backups, until you delete the comparison.
- **The app still makes no network request.** Only `promptpro-cli compare` does. The Privacy page now says: "Prompts leave this computer only if you send them to a model elsewhere from the command line."
- **[Look back and undo](docs/manual/command-line.md#look-back-and-undo) from the command line:** `history` lists, prints and compares a prompt's versions, and `restore` brings back a version or a deleted prompt.
- **[Export and import](docs/manual/command-line.md#move-or-back-up-your-library) from the command line,** with `--dry-run` to see what an import would change.
- **[Tab completion](docs/manual/command-line.md#finish-names-with-tab)** of commands, prompts, blanks and their choices in zsh, bash and fish.
- **Fix: an import that failed partway** kept what it had already added. It now adds everything or nothing, in the app too.
- **Fix: comparing two versions of a prompt** marked every line after the first change as changed.
- **Fix: `--help` of a command** left out some of its options, and output piped into a program that stops reading early ended with an error message.
- **SECURITY.md** said that `promptpro-cli` writes no file. It now names the one it writes, the file you give to `export`.

### Files

| Platform | Files |
| --- | --- |
| macOS (Apple Silicon) | `PromptPro_1.1.14_aarch64.dmg`, `PromptPro_1.1.14_aarch64.app.zip`, `promptpro-host-1.1.14-macos-aarch64` |
| Linux (x86_64) | `prompt-pro_1.1.14_amd64.deb`, `prompt-pro_1.1.14_amd64.AppImage` |
| Browser extension | `promptpro-extension-1.1.14.zip` (Chrome: **Load unpacked**; Firefox: temporary add-on) |

`promptpro-cli` is inside the app zip, the disk image and the Linux files; it is not a separate download. No Windows files are attached to this release (see Known gaps). The [install page](docs/manual/install.md) has the steps for each file.

### How the files are built

The v1.1.14 files were built by hand on 2026-12-22 on an Apple Silicon Mac running macOS 26.7.3, from commit `25f8e8d` of the development history. That history is not published: this repository's 1.1.14 commit is the tree of that commit with these release notes and the test that checks them added; neither changes app code or what goes into a file. No hosted build exists for this release.

- macOS: `ci/macos/release.sh`, which runs `npm ci` and `npm run build:macos` (Tauri CLI 1.6.3) in a clean copy of the commit, with the Developer ID Application certificate of team `74P86QE43S` and an App Store Connect API key. Tauri signs every program and the bundle with the hardened runtime and a secure timestamp, has Apple notarize the app and staples the ticket to it before it makes the disk image; the script then signs, notarizes and staples the disk image and notarizes the helper.
- Linux: `ci/linux/release.sh`, which builds both files from the commit in a `linux/amd64` Ubuntu 22.04 container (Docker 29.10.1, emulated on the Mac) and starts each on a clean Ubuntu 22.04 before it prints their sums.
- The extension zip is the `chrome-extension` folder of the commit.

To check the files:

```bash
gh release download v1.1.14 --repo jacob-adm/promptpro && shasum -a 256 -c SHA256SUMS.txt
```

On a Mac, `spctl -a -vv -t open --context context:primary-signature PromptPro_1.1.14_aarch64.dmg` also shows that Apple notarized the disk image.

| File | SHA-256 |
| --- | --- |
| `PromptPro_1.1.14_aarch64.dmg` | `4396b88fe430d43dd3859228c49c6118bfeb48f7f57378228e7ba97ef4dba3b1` |
| `PromptPro_1.1.14_aarch64.app.zip` | `e73f75c7ca36807cab3fc5fccb495142a6ff59e5fd060694f7aa800e164a5f8b` |
| `promptpro-host-1.1.14-macos-aarch64` | `db3c5d5bccdc06e325a9e9b311ec7219aefb05f8d651ef852868e2f9a98f370d` |
| `prompt-pro_1.1.14_amd64.deb` | `fea1c0882bacc68b303d09df93bff7619ff339db953c58dd113cc15dcdbf341c` |
| `prompt-pro_1.1.14_amd64.AppImage` | `1855651703cd13ef8194f823b310173a93cab77913838c706c88764c268ee117` |
| `promptpro-extension-1.1.14.zip` | `a2368ee3c786b86328cc9cd81b77a79174cd61bf6c0dcce1af9baf2f0624eeec` |

### Verification

On 2026-12-22, by the gates in [docs/RELEASE_CHECKLIST.md](docs/RELEASE_CHECKLIST.md), all on commit `25f8e8d`:

- `ci/e2e/run.sh` passed 96 of 96 workflow checks on the real Linux app, none retried.
- `ci/linux/run.sh` passed: 276 Rust and 483 frontend tests, and the `.deb` installed and started on a clean Ubuntu 22.04.
- `ci/macos/run.sh` passed 29 of 29 checks on the real macOS app, on the first run.
- `ci/windows/run.sh` passed: the Windows build compiles and its Rust tests pass under Wine; the app is not started. The emulator that runs Wine on this Mac crashed during two tests. The gate now runs a test again when that crash is in its output, and only then, and both passed.

New workflow checks drive the real app: versions and deleted prompts are listed and restored from a terminal (W-135); a library is exported and imported (W-136); Tab finishes names in a real terminal (W-137); two prompts are compared and picked in a terminal (W-138), and in the app across a restart (W-139). These use a stand-in for the model.

Real models were tried by hand on macOS during development, before the release commit: `llama3.2:1b` in Ollama, two models in LM Studio, `ollama run` as a program, and OpenRouter, where a key from the keychain and a free model got both answers back. No model that charges was used.

Gatekeeper (`spctl`) accepts the app unpacked from the release zip and the release disk image, each as `source=Notarized Developer ID`, and `xcrun stapler validate` passes on both. Apple's notary service accepted the app, the disk image and the helper. `promptpro-cli` inside the zipped app, and in the `.deb` on a clean Ubuntu 22.04, reports 1.1.14. Without a keychain, as in that container, it says so and saves no key.

### Checked on

- macOS 26.7.3, Apple Silicon, 2026-12-22: the automated gates and the signature checks above.
- Ubuntu 22.04 (in a container with a virtual display), 2026-12-22: the automated gates above. The x86_64 release files, emulated: the `.deb` installed with `apt` and started; the AppImage's contents, unpacked from the release file, started next to a desktop's font and graphics libraries.
- The hand checks in sections 2 to 4 of the release checklist were not run for 1.1.14, and the release's download had not been opened by hand when these notes were written.

### Known gaps

- **Comparing on models not tried for real:** llama.cpp, Jan and vLLM, and every paid service except OpenRouter, were tested only against a stand-in. The real services were reached with an invalid key, and each refused it.
- **Keys** were saved, replaced and removed for real in the macOS keychain only, not on Linux or Windows.
- **Picking after inputs from a pipe** was tried by hand on macOS only and has no automated test.
- **An answer can give its prompt away,** for example by its length or language, even though the prompt is not named.
- **Signing, checked by hand:** whether `promptpro-cli` started from a terminal runs before the downloaded app has been opened once was not checked; the manual still says to open the app first.
- **The command line program** has not been run on Linux outside a container, and not on Windows. Over MCP, the prompts were checked with test clients and in Claude Code; not in each app the manual names.
- **Hand checks not run for 1.1.14:** on macOS, inserting with Accessibility allowed in an installed copy (W-52), the Deck's shortcut over another app, a prompt hotkey with blanks, the rest of the menu bar menu (W-84) and opening a prompt in an external editor (W-12); on Linux, inserting into another app (W-52), the tray menu (W-84) and the external editor (W-12); the extension's keyboard commands (W-107); Brave and Edge.
- **Tooltips** outside the prompt editor were checked by unit tests and the end-to-end workflows, not looked at by hand.
- **Pausing at the moment a filter is saved:** a pause from the menu in the instant the Inbox is saving a filter can still be undone by that save.
- **Restoring a backup** was not tried on macOS, and undoing a restore has no test.
- **Menu bar icon on a light menu bar** was not looked at; a template image follows the menu bar's colour.
- **Linux:** the files have not been run on a real x86_64 computer or in a desktop session (X11 or Wayland), only emulated in containers. The `.AppImage` was not executed as a file: its contents were unpacked from it and started. An AppImage relies on the font and graphics libraries of a desktop system, and on FUSE to run directly. The Linux files are not signed; check them against the sums above.
- **Windows:** no Windows files. The app compiles for Windows and its Rust tests pass under Wine, but it has never been started on Windows.
- **Firefox:** temporary add-on only until a signed listing exists. Chrome: not on the Chrome Web Store.
- No auto-update, and no Intel macOS build.

## v1.1.13 (2026-12-22)

1.1.13 lets you undo edits and deletes, and lets you change your library from the command line. On macOS it also fixes a fault where inserting a prompt could type the letter "v" instead. The browser extension has a new version number and no other change. Use it instead of 1.1.12.

### What's new since v1.1.12

- **Fix, macOS: an inserted prompt no longer arrives as the letter "v".** On a busy Mac, pasting from the Command Deck, a hotkey or the menu bar could type a plain "v" into the app in front, in place of any text selected there. The prompt was still on the clipboard. The paste key now carries Command itself instead of relying on macOS to have registered it in time.
- **Edits can be undone.** When a prompt's text is replaced, by the app, the extension, a synced file, an import or the command line, the old text is kept in its [history](docs/manual/prompts.md#version-history) as "Saved automatically", up to 50 per prompt. Checkpoints you make yourself are not counted and not removed.
- **Deleted prompts can be restored** for 30 days, with their history, from [Recently deleted](docs/manual/prompts.md#restore-a-deleted-prompt) under the prompt list. You can also delete them there for good.
- **Write from the command line.** [`promptpro-cli`](docs/manual/command-line.md#add-edit-and-delete-prompts) can `add`, `edit`, `favorite` and `delete` prompts, with text from a file or a pipe.
- **Let an agent write, if you choose.** `promptpro-cli mcp --allow-write` lets an agent [add and edit prompts](docs/manual/command-line.md#let-an-agent-add-and-edit-prompts), never delete them. It is off by default. A text the agent did not write is kept as a permanent version before it is replaced.
- **Fix: a date format that does not exist** in a prompt, such as `[DATE FORMAT="%Q"]`, stopped `promptpro-cli` and its MCP server. It now stays in the text as written, and the command line and MCP report it.
- **Fix: MCP calls with a wrong argument** are refused with a message that names it. Before, `list_prompts` with `"favorites": "yes"` listed the whole library.
- **SECURITY.md** said that no release file is signed. It now says which files are.

### Files

| Platform | Files |
| --- | --- |
| macOS (Apple Silicon) | `PromptPro_1.1.13_aarch64.dmg`, `PromptPro_1.1.13_aarch64.app.zip`, `promptpro-host-1.1.13-macos-aarch64` |
| Linux (x86_64) | `prompt-pro_1.1.13_amd64.deb`, `prompt-pro_1.1.13_amd64.AppImage` |
| Browser extension | `promptpro-extension-1.1.13.zip` (Chrome: **Load unpacked**; Firefox: temporary add-on) |

`promptpro-cli` is inside the app zip, the disk image and the Linux files; it is not a separate download. No Windows files are attached to this release (see Known gaps). The [install page](docs/manual/install.md) has the steps for each file.

### How the files are built

The v1.1.13 files were built by hand on 2026-12-22 on an Apple Silicon Mac running macOS 26.7.3, from commit `28897a0` of the development history. That history is not published: this repository's 1.1.13 commit is the tree of that commit with these release notes, the test that checks them and a correction to a macOS check added; none changes app code or what goes into a file. No hosted build exists for this release.

- macOS: `ci/macos/release.sh`, which runs `npm ci` and `npm run build:macos` (Tauri CLI 1.6.3) in a clean copy of the commit, with the Developer ID Application certificate of team `74P86QE43S` and an App Store Connect API key. Tauri signs every program and the bundle with the hardened runtime and a secure timestamp, has Apple notarize the app and staples the ticket to it before it makes the disk image; the script then signs, notarizes and staples the disk image and notarizes the helper.
- Linux: `ci/linux/release.sh`, which builds both files from the commit in a `linux/amd64` Ubuntu 22.04 container (Docker 29.10.1, emulated on the Mac) and starts each on a clean Ubuntu 22.04 before it prints their sums.
- The extension zip is the `chrome-extension` folder of the commit.

To check the files:

```bash
gh release download v1.1.13 --repo jacob-adm/promptpro && shasum -a 256 -c SHA256SUMS.txt
```

On a Mac, `spctl -a -vv -t open --context context:primary-signature PromptPro_1.1.13_aarch64.dmg` also shows that Apple notarized the disk image.

| File | SHA-256 |
| --- | --- |
| `PromptPro_1.1.13_aarch64.dmg` | `44da2fb38ae73b8870bca4bf85251b402f33980bc778bec36c1fd093c905ac1e` |
| `PromptPro_1.1.13_aarch64.app.zip` | `cf4c0b79cb6b004aef61a1621bdd25bb9777bc2614d15554d88e38ca13911d4c` |
| `promptpro-host-1.1.13-macos-aarch64` | `b8a5d9373e06b4f1251d00189439491e79199ddd426e1dc00f79825c68dfc40d` |
| `prompt-pro_1.1.13_amd64.deb` | `2723cad052d240684282fc9a12a38dd78e5e9634199c3756075fce9515ca5f78` |
| `prompt-pro_1.1.13_amd64.AppImage` | `00d120e16f624f50a5b65251af11204098b59525d3d2cf7519095bc7955bdb9c` |
| `promptpro-extension-1.1.13.zip` | `b28bc83646de7582b2d4ac1fb30b30e4f2e5ea2b13b4bcaa82baadf6030dccd7` |

### Verification

On 2026-12-22, by the gates in [docs/RELEASE_CHECKLIST.md](docs/RELEASE_CHECKLIST.md). On commit `28897a0`: `ci/e2e/run.sh` passed 91 of 91 workflow checks on the real Linux app, none retried; `ci/linux/run.sh` passed (231 Rust and 474 frontend tests, and the `.deb` installed and started on a clean Ubuntu 22.04); and `ci/windows/run.sh` passed (the Windows build compiles and its Rust tests pass under Wine; the app is not started).

`ci/macos/run.sh` passed 29 of 29 checks on the real macOS app, on `28897a0` plus the correction to its check of unsaved drafts. Three earlier runs with the same app code each had one or two failures:

- The Dock menu did not open for W-85 and W-100, once. The Mac may have been in use. Both passed in the three runs after it.
- The unsaved-draft check failed twice on its own leftover text: it did not empty the editor at its end. It is corrected.
- Chromium did not load the extension in time for W-108, once, while the Linux files were being built on the same Mac. The run that passed had the Mac to itself.

W-121, pasting into the Ladybird browser, got a plain "v" in the run before the paste fix and in one run for 1.1.12. It passed in all four runs with the fix. The fault came and went, so those passes alone do not prove the fix; a unit test also checks that the paste key carries Command, and fails without the change.

New workflow checks drive the real app: text replaced without a checkpoint is restored (W-131); a deleted prompt is restored with its history or deleted for good (W-132); prompts added, edited, marked and deleted from a terminal show in the open app (W-133); an agent's write is refused without `--allow-write` and saved with it (W-134). Claude Code, connected to a made-up library with a build of the same command line code, edited and added prompts with the option and could not delete one; without the option it changed nothing.

Gatekeeper (`spctl`) accepts the app unpacked from the release zip and the release disk image, each as `source=Notarized Developer ID`, and `xcrun stapler validate` passes on both. Apple's notary service accepted the app, the disk image and the helper. `promptpro-cli` inside the zipped app reports 1.1.13.

### Checked on

- macOS 26.7.3, Apple Silicon, 2026-12-22: the automated gates and the signature checks above.
- Ubuntu 22.04 (in a container with a virtual display), 2026-12-22: the automated gates above. The x86_64 release files, emulated: the `.deb` installed with `apt` and started; the AppImage's contents, unpacked from the release file, started next to a desktop's font and graphics libraries.
- The hand checks in sections 2 to 4 of the release checklist were not run for 1.1.13, and the release's download had not been opened by hand when these notes were written.

### Known gaps

- **Signing, checked by hand:** whether `promptpro-cli` started from a terminal runs before the downloaded app has been opened once was not checked; the manual still says to open the app first.
- **The command line program** has not been run on Linux outside a container, and not on Windows. Over MCP, the prompts were checked with test clients and in Claude Code; not in each app the manual names.
- **Hand checks not run for 1.1.13:** on macOS, inserting with Accessibility allowed in an installed copy (W-52), the Deck's shortcut over another app, a prompt hotkey with blanks, the rest of the menu bar menu (W-84) and opening a prompt in an external editor (W-12); on Linux, inserting into another app (W-52), the tray menu (W-84) and the external editor (W-12); the extension's keyboard commands (W-107); Brave and Edge.
- **Tooltips** outside the prompt editor were checked by unit tests and the end-to-end workflows, not looked at by hand.
- **Pausing at the moment a filter is saved:** a pause from the menu in the instant the Inbox is saving a filter can still be undone by that save.
- **Restoring a backup** was not tried on macOS, and undoing a restore has no test.
- **Menu bar icon on a light menu bar** was not looked at; a template image follows the menu bar's colour.
- **Linux:** the files have not been run on a real x86_64 computer or in a desktop session (X11 or Wayland), only emulated in containers. The `.AppImage` was not executed as a file: its contents were unpacked from it and started. An AppImage relies on the font and graphics libraries of a desktop system, and on FUSE to run directly. The Linux files are not signed; check them against the sums above.
- **Windows:** no Windows files. The app compiles for Windows and its Rust tests pass under Wine, but it has never been started on Windows.
- **Firefox:** temporary add-on only until a signed listing exists. Chrome: not on the Chrome Web Store.
- No auto-update, and no Intel macOS build.

## v1.1.12 (2026-12-17)

1.1.12 fixes three things in the browser extension: the in-page picker's layout, the side panel header's **New** button in a narrow panel, and "used just now" on prompts nobody had used. The desktop app does the same as in 1.1.11. Like 1.1.10 and 1.1.11, the macOS files are signed with a Developer ID and notarized by Apple. Use it instead of 1.1.11, and load the new extension zip in place of the old one.

### What's new since v1.1.11

- **Fix: the in-page picker lists its prompts again.** From 1.1.0 to 1.1.11 the picker showed its search box, categories, prompts and key hints side by side, with the prompts squeezed into a narrow column. They are one above the other again. Searching and choosing a prompt worked before and still work.
- **Fix: the side panel header fits a narrow side panel.** The header needed 427 px, so at the usual side panel widths of 320 to 400 px the **New** button ran off its right edge. In a panel up to 440 px wide the connection status now sits under the name and **New** shows only its **+**.
- **Fix: "never used" for prompts nobody has used.** The side panel said "used just now" about the seven starter prompts of a new install, and about a prompt saved while the PromptPro app could not be reached. Starter prompts now say "never used", and saving a prompt keeps the last-used time it had. Prompts stamped by an earlier version keep that time.

### Files

| Platform | Files |
| --- | --- |
| macOS (Apple Silicon) | `PromptPro_1.1.12_aarch64.dmg`, `PromptPro_1.1.12_aarch64.app.zip`, `promptpro-host-1.1.12-macos-aarch64` |
| Linux (x86_64) | `prompt-pro_1.1.12_amd64.deb`, `prompt-pro_1.1.12_amd64.AppImage` |
| Browser extension | `promptpro-extension-1.1.12.zip` (Chrome: **Load unpacked**; Firefox: temporary add-on) |

`promptpro-cli` is inside the app zip, the disk image and the Linux files; it is not a separate download. No Windows files are attached to this release (see Known gaps). The [install page](docs/manual/install.md) has the steps for each file.

### How the files are built

The v1.1.12 files were built by hand on 2026-12-17 on an Apple Silicon Mac running macOS 26.7.3, from commit `3071b7d` of the development history. That history is not published: this repository's 1.1.12 commit is the tree of that commit with these release notes and the test that checks them added; neither changes app code or what goes into a file. No hosted build exists for this release.

- macOS: `ci/macos/release.sh`, which runs `npm ci` and `npm run build:macos` (Tauri CLI 1.6.3) in a clean copy of the commit, with the Developer ID Application certificate of team `74P86QE43S` and an App Store Connect API key. Tauri signs every program and the bundle with the hardened runtime and a secure timestamp, has Apple notarize the app and staples the ticket to it before it makes the disk image; the script then signs, notarizes and staples the disk image and notarizes the helper.
- Linux: `ci/linux/release.sh`, which builds both files from the commit in a `linux/amd64` Ubuntu 22.04 container (Docker 29.10.1, emulated on the Mac) and starts each on a clean Ubuntu 22.04 before it prints their sums.
- The extension zip is the `chrome-extension` folder of the commit.

To check the files:

```bash
gh release download v1.1.12 --repo jacob-adm/promptpro && shasum -a 256 -c SHA256SUMS.txt
```

On a Mac, `spctl -a -vv -t open --context context:primary-signature PromptPro_1.1.12_aarch64.dmg` also shows that Apple notarized the disk image.

| File | SHA-256 |
| --- | --- |
| `PromptPro_1.1.12_aarch64.dmg` | `5713f42385cda8fdf98d4547d4438a0896492063dec2bebb69adce8a93f2baf4` |
| `PromptPro_1.1.12_aarch64.app.zip` | `63b8f9bde3d31a9e7a8198d9af2e8e8818a4b49a270ccb9d3b696dae49936337` |
| `promptpro-host-1.1.12-macos-aarch64` | `2c25374e74b0c5c02108a942b946410af3818311f012f189de52e730052e0454` |
| `prompt-pro_1.1.12_amd64.deb` | `31564c5dc22fdb9a0febf7991505bf4fb550b962cbb83732408f0c2afdd9d5d7` |
| `prompt-pro_1.1.12_amd64.AppImage` | `8411e5aee8ab2d24bb4d3cc04724e1a9a376220ed59785f96c40a698402568eb` |
| `promptpro-extension-1.1.12.zip` | `5322b8847ab1b17fbee8a8cb970b4bfc0f23cb3003468f255c38fc1b36d0587d` |

### Verification

On 2026-12-17, by the gates in [docs/RELEASE_CHECKLIST.md](docs/RELEASE_CHECKLIST.md), all on commit `3071b7d`: `ci/macos/run.sh` passed 28 of 29 checks on the real macOS app; the 29th, W-121 (insert a prompt from the Command Deck into the Ladybird browser), failed once when its paste reached the page as a plain "v", and passed when run again on its own on the same build; `ci/e2e/run.sh` passed 87 of 87 workflow checks on the real Linux app, none retried; `ci/linux/run.sh` passed (202 Rust and 466 frontend tests, and the `.deb` installed and started on a clean Ubuntu 22.04, where the installed `promptpro-cli` reported 1.1.12); and `ci/windows/run.sh` passed (the Windows build compiles and its Rust tests pass under Wine; the app is not started).

Gatekeeper (`spctl`) accepts the app unpacked from the release zip and the release disk image, each as `source=Notarized Developer ID`, and `xcrun stapler validate` passes on both. Apple's notary service accepted the app, the disk image and the helper. `promptpro-cli` inside the zipped app reports 1.1.12.

Each fix has a test that fails on the code before it and passes with it: the header check in W-102 sets the side panel to 320 px and clicks **New**; three unit tests run the extension's real background script for the starter prompts, an edit and a new prompt; the picker check in W-101 and W-106 compares where the search box, categories, list and key hints sit. On macOS the picker check also passed in Google Chrome (W-117).

### Checked on

- macOS 26.7.3, Apple Silicon, 2026-12-17: the automated gates and the signature checks above.
- Ubuntu 22.04 (in a container with a virtual display), 2026-12-17: the automated gates above. The x86_64 release files, emulated: the `.deb` installed with `apt` and started; the AppImage's contents, unpacked from the release file, started next to a desktop's font and graphics libraries.
- The hand checks in sections 2 to 4 of the release checklist were not run for 1.1.12, and the release's download had not been opened by hand when these notes were written.

### Known gaps

- **Signing, checked by hand:** whether `promptpro-cli` started from a terminal runs before the downloaded app has been opened once was not checked; the manual still says to open the app first.
- **The command line program** has not been run on Linux outside a container, and not on Windows. Over MCP, the prompts were checked with test clients and, with 1.1.8, in Claude Code; not in each app the manual names.
- **Hand checks not run for 1.1.12:** on macOS, inserting with Accessibility allowed in an installed copy (W-52), the Deck's shortcut over another app, a prompt hotkey with blanks, the rest of the menu bar menu (W-84) and opening a prompt in an external editor (W-12); on Linux, inserting into another app (W-52), the tray menu (W-84) and the external editor (W-12); the extension's keyboard commands (W-107); Brave and Edge.
- **Tooltips** outside the prompt editor were checked by unit tests and the end-to-end workflows, not looked at by hand.
- **Pausing at the moment a filter is saved:** a pause from the menu in the instant the Inbox is saving a filter can still be undone by that save.
- **Restoring a backup** was not tried on macOS, and undoing a restore has no test.
- **Menu bar icon on a light menu bar** was not looked at; a template image follows the menu bar's colour.
- **Linux:** the files have not been run on a real x86_64 computer or in a desktop session (X11 or Wayland), only emulated in containers. The `.AppImage` was not executed as a file: its contents were unpacked from it and started. An AppImage relies on the font and graphics libraries of a desktop system, and on FUSE to run directly. The Linux files are not signed; check them against the sums above.
- **Windows:** no Windows files. The app compiles for Windows and its Rust tests pass under Wine, but it has never been started on Windows.
- **Firefox:** temporary add-on only until a signed listing exists. Chrome: not on the Chrome Web Store.
- No auto-update, and no Intel macOS build.

## v1.1.11 (2026-12-17)

1.1.11 fixes Live Preview for prompts with blanks and, like 1.1.10, is signed with a Developer ID and notarized by Apple on macOS. Use it instead of 1.1.10.

### What's new since v1.1.10

- **Fix: Live Preview shows what will be pasted for a prompt with blanks.** In 1.1.10 and earlier, for a prompt with a blank such as `{{name}}`, **What will be pasted** and the preview under the editor kept saying to type in the Template tab, and a test value typed for a blank changed nothing. While such a prompt was open, the editor also redrew itself without pause. Prompts without blanks were not affected, and inserting, copying and the Command Deck were not affected.
- **Accessibility after an update from 1.1.9 or earlier.** The install page now says what to do when the Command Deck says PromptPro needs keyboard control although its switch is on: remove PromptPro from the Accessibility list with **−**, or run `tccutil reset Accessibility com.promptpro.dev` in Terminal, then add it again with **+**. Turning the switch on is not enough, because macOS ties the permission to how the app is signed, and the signature changed in 1.1.10.

### Files

| Platform | Files |
| --- | --- |
| macOS (Apple Silicon) | `PromptPro_1.1.11_aarch64.dmg`, `PromptPro_1.1.11_aarch64.app.zip`, `promptpro-host-1.1.11-macos-aarch64` |
| Linux (x86_64) | `prompt-pro_1.1.11_amd64.deb`, `prompt-pro_1.1.11_amd64.AppImage` |
| Browser extension | `promptpro-extension-1.1.11.zip` (Chrome: **Load unpacked**; Firefox: temporary add-on) |

`promptpro-cli` is inside the app zip, the disk image and the Linux files; it is not a separate download. No Windows files are attached to this release (see Known gaps). The [install page](docs/manual/install.md) has the steps for each file.

### How the files are built

The v1.1.11 files were built by hand on 2026-12-17 on an Apple Silicon Mac running macOS 26.7.3, from commit `56a47ce` of the development history. That history is not published: this repository's 1.1.11 commit is the tree of that commit with these release notes and the test that checks them added; neither changes app code or what goes into a file. No hosted build exists for this release.

- macOS: `ci/macos/release.sh`, which runs `npm ci` and `npm run build:macos` (Tauri CLI 1.6.3) in a clean copy of the commit, with the Developer ID Application certificate of team `74P86QE43S` and an App Store Connect API key. Tauri signs every program and the bundle with the hardened runtime and a secure timestamp, has Apple notarize the app and staples the ticket to it before it makes the disk image; the script then signs, notarizes and staples the disk image and notarizes the helper.
- Linux: `ci/linux/release.sh`, which builds both files from the commit in a `linux/amd64` Ubuntu 22.04 container (Docker 29.10.1, emulated on the Mac) and starts each on a clean Ubuntu 22.04 before it prints their sums.
- The extension zip is the `chrome-extension` folder of the commit.

To check the files:

```bash
gh release download v1.1.11 --repo jacob-adm/promptpro && shasum -a 256 -c SHA256SUMS.txt
```

On a Mac, `spctl -a -vv -t open --context context:primary-signature PromptPro_1.1.11_aarch64.dmg` also shows that Apple notarized the disk image.

| File | SHA-256 |
| --- | --- |
| `PromptPro_1.1.11_aarch64.dmg` | `13ee62611979d9a5601582d91e629374b3cecc5b4776ee45344193323d6cb43f` |
| `PromptPro_1.1.11_aarch64.app.zip` | `65b2649955d536729046de78024855a527815706747913e25f52947a4cadea76` |
| `promptpro-host-1.1.11-macos-aarch64` | `a460d09c5c47b206c71a3a7dc22a729f98e2c8c73b0fc69f6d4191f33673a69e` |
| `prompt-pro_1.1.11_amd64.deb` | `acbaf562bbff99ae40d64a175f9353c7821554fb63871880bd39e76d15f0078b` |
| `prompt-pro_1.1.11_amd64.AppImage` | `7a985a96a754fb8dab318074baf908ee5f866eab096aff854087e18d187d5125` |
| `promptpro-extension-1.1.11.zip` | `3122af1d5ef003bd95ab34b2f43c5c56ee9db38e7d040b64433c6214ec917f63` |

### Verification

On 2026-12-17, by the gates in [docs/RELEASE_CHECKLIST.md](docs/RELEASE_CHECKLIST.md), all on commit `56a47ce`: `ci/macos/run.sh` passed 29 of 29 checks on the real macOS app, none retried; `ci/e2e/run.sh` passed 87 of 87 workflow checks on the real Linux app, none retried; `ci/linux/run.sh` passed (202 Rust and 461 frontend tests, and the `.deb` installed and started on a clean Ubuntu 22.04, where the installed `promptpro-cli` reported 1.1.11); and `ci/windows/run.sh` passed (the Windows build compiles and its Rust tests pass under Wine; the app is not started).

Gatekeeper (`spctl`) accepts the app unpacked from the release zip and the release disk image, each as `source=Notarized Developer ID`, and `xcrun stapler validate` passes on both. Apple's notary service accepted the app, the disk image and the helper. `promptpro-cli` inside the zipped app reports 1.1.11.

The Live Preview fix has a test that fails on 1.1.10's editor and passes on 1.1.11's. In a built Linux app with the fix, a prompt with a blank and a typed test value shows the filled text in Live Preview.

### Checked on

- macOS 26.7.3, Apple Silicon, 2026-12-17: the automated gates and the signature checks above.
- Ubuntu 22.04 (in a container with a virtual display), 2026-12-17: the automated gates above. The x86_64 release files, emulated: the `.deb` installed with `apt` and started; the AppImage's contents, unpacked from the release file, started next to a desktop's font and graphics libraries.
- The hand checks in sections 2 to 4 of the release checklist were not run for 1.1.11, and the release's download had not been opened by hand when these notes were written.

### Known gaps

- **Signing, checked by hand:** whether `promptpro-cli` started from a terminal runs before the downloaded app has been opened once was not checked; the manual still says to open the app first.
- **The command line program** has not been run on Linux outside a container, and not on Windows. Over MCP, the prompts were checked with test clients and, with 1.1.8, in Claude Code; not in each app the manual names.
- **Hand checks not run for 1.1.11:** on macOS, inserting with Accessibility allowed in an installed copy (W-52), the Deck's shortcut over another app, a prompt hotkey with blanks, the rest of the menu bar menu (W-84) and opening a prompt in an external editor (W-12); on Linux, inserting into another app (W-52), the tray menu (W-84) and the external editor (W-12); the extension's keyboard commands (W-107); Brave and Edge.
- **Tooltips** outside the prompt editor were checked by unit tests and the end-to-end workflows, not looked at by hand.
- **Pausing at the moment a filter is saved:** a pause from the menu in the instant the Inbox is saving a filter can still be undone by that save.
- **Restoring a backup** was not tried on macOS, and undoing a restore has no test.
- **Menu bar icon on a light menu bar** was not looked at; a template image follows the menu bar's colour.
- **Linux:** the files have not been run on a real x86_64 computer or in a desktop session (X11 or Wayland), only emulated in containers. The `.AppImage` was not executed as a file: its contents were unpacked from it and started. An AppImage relies on the font and graphics libraries of a desktop system, and on FUSE to run directly. The Linux files are not signed; check them against the sums above.
- **Windows:** no Windows files. The app compiles for Windows and its Rust tests pass under Wine, but it has never been started on Windows.
- **Firefox:** temporary add-on only until a signed listing exists. Chrome: not on the Chrome Web Store.
- No auto-update, and no Intel macOS build.

## v1.1.10 (2026-12-17)

1.1.10 is the first release whose macOS files are signed with a Developer ID and notarized by Apple, so macOS opens it without **Open Anyway**. The app does the same as 1.1.9. Use it instead of 1.1.9 on macOS. On Linux the two differ only in their version number.

### What's new since v1.1.9

- **Signed and notarized on macOS.** The app, the programs inside it (`promptpro-cli` and `promptpro-host`), the disk image and the helper on its own are signed with the Developer ID of Jacob Adm (team `74P86QE43S`) and notarized by Apple. The app and the disk image carry Apple's ticket, so the check also works offline. The disk image opens without a warning, and macOS asks once whether to open an app downloaded from the internet. To check an installed copy yourself, run `spctl -a -vv -t exec /Applications/PromptPro.app`. It prints `accepted` and `source=Notarized Developer ID`.
- **Accessibility may need allowing again, once.** macOS ties the Accessibility permission to how an app is signed. 1.1.9 and earlier were signed ad hoc, so after you install 1.1.10, PromptPro may say it needs keyboard control even though System Settings › Privacy & Security › Accessibility lists it as allowed. Remove PromptPro from that list with **−**, then add it again with **+**.
- The install page and the README no longer send you through **Open Anyway**. Its steps are kept for 1.1.9 and earlier.

### Files

| Platform | Files |
| --- | --- |
| macOS (Apple Silicon) | `PromptPro_1.1.10_aarch64.dmg`, `PromptPro_1.1.10_aarch64.app.zip`, `promptpro-host-1.1.10-macos-aarch64` |
| Linux (x86_64) | `prompt-pro_1.1.10_amd64.deb`, `prompt-pro_1.1.10_amd64.AppImage` |
| Browser extension | `promptpro-extension-1.1.10.zip` (Chrome: **Load unpacked**; Firefox: temporary add-on) |

`promptpro-cli` is inside the app zip, the disk image and the Linux files; it is not a separate download. No Windows files are attached to this release (see Known gaps). The [install page](docs/manual/install.md) has the steps for each file.

### How the files are built

The v1.1.10 files were built by hand on 2026-12-17 on an Apple Silicon Mac running macOS 26.7.3, from commit `cac2990` of the development history. That history is not published: this repository's 1.1.10 commit is the tree of that commit with these release notes and the test that checks them added; neither changes app code or what goes into a file. No hosted build exists for this release.

- macOS: `ci/macos/release.sh`, which runs `npm ci` and `npm run build:macos` (Tauri CLI 1.6.3) in a clean copy of the commit, with the Developer ID Application certificate of team `74P86QE43S` and an App Store Connect API key. Tauri signs every program and the bundle with the hardened runtime and a secure timestamp, has Apple notarize the app and staples the ticket to it before it makes the disk image. The script then signs, notarizes and staples the disk image, has Apple notarize the helper, and prints the sums only after `codesign`, `stapler` and Gatekeeper (`spctl`) accept each file. The app zip is `ditto -c -k --keepParent` of the stapled `PromptPro.app`, and the helper is the `promptpro-host` inside it.
- Linux: `ci/linux/release.sh`, which builds both files from the commit in a `linux/amd64` Ubuntu 22.04 container (Docker 29.10.1, emulated on the Mac) and starts each on a clean Ubuntu 22.04 before it prints their sums.
- The extension zip is the `chrome-extension` folder of the commit.

To check the files:

```bash
gh release download v1.1.10 --repo jacob-adm/promptpro && shasum -a 256 -c SHA256SUMS.txt
```

On a Mac, `spctl -a -vv -t open --context context:primary-signature PromptPro_1.1.10_aarch64.dmg` also shows that Apple notarized the disk image.

| File | SHA-256 |
| --- | --- |
| `PromptPro_1.1.10_aarch64.dmg` | `042a77152ccd2fbff38f3840db7b2e11c2e21546a1a041a20b7d7df7c22c24a7` |
| `PromptPro_1.1.10_aarch64.app.zip` | `39f2c6e2b7f5da96fb6d1eabd385a8152ef8b788a027518cd939cf448ae1a12f` |
| `promptpro-host-1.1.10-macos-aarch64` | `bc1929caeb201a8d0e685cae02ec6118d074cdc38453f8640a7de3da1b0e5755` |
| `prompt-pro_1.1.10_amd64.deb` | `84a73df1e5c97313f02905cf6450c2e9991fd9139fa4c242d6144cb65d382212` |
| `prompt-pro_1.1.10_amd64.AppImage` | `395c26ec5f966b5b79bf2e1818c49877e630d20abedc4f38de3f795487503557` |
| `promptpro-extension-1.1.10.zip` | `68ca6f5bf77a3186f1924d4aaa6a3ad3edaf1028babd547f8bd42dc7e28e6e45` |

### Verification

On 2026-12-17, by the gates in [docs/RELEASE_CHECKLIST.md](docs/RELEASE_CHECKLIST.md), all on commit `cac2990`: `ci/macos/run.sh` passed 29 of 29 checks on the real macOS app, none retried; `ci/e2e/run.sh` passed 87 of 87 workflow checks on the real Linux app, none retried; `ci/linux/run.sh` passed (202 Rust and 457 frontend tests, and the `.deb` installed and started on a clean Ubuntu 22.04, where the installed `promptpro-cli` reported 1.1.10); and `ci/windows/run.sh` passed (the Windows build compiles and its Rust tests pass under Wine; the app is not started).

Gatekeeper (`spctl`) accepts the app unpacked from the release zip and the release disk image, each as `source=Notarized Developer ID`, and `xcrun stapler validate` passes on both. Apple's notary service accepted the app, the disk image and the helper. `promptpro-cli` inside the zipped app reports 1.1.10.

### Checked on

- macOS 26.7.3, Apple Silicon, 2026-12-17: the automated gates and the signature checks above.
- Ubuntu 22.04 (in a container with a virtual display), 2026-12-17: the automated gates above. The x86_64 release files, emulated: the `.deb` installed with `apt` and started; the AppImage's contents, unpacked from the release file, started next to a desktop's font and graphics libraries.
- The hand checks in sections 2 to 4 of the release checklist were not run for 1.1.10, and the release's download had not been opened by hand when these notes were written.

### Known gaps

- **Signing, checked by hand:** whether `promptpro-cli` started from a terminal runs before the downloaded app has been opened once was not checked; the manual still says to open the app first.
- **The command line program** has not been run on Linux outside a container, and not on Windows. Over MCP, the prompts were checked with test clients and, with 1.1.8, in Claude Code; not in each app the manual names.
- **Hand checks not run for 1.1.10:** on macOS, inserting with Accessibility allowed in an installed copy (W-52), the Deck's shortcut over another app, a prompt hotkey with blanks, the rest of the menu bar menu (W-84) and opening a prompt in an external editor (W-12); on Linux, inserting into another app (W-52), the tray menu (W-84) and the external editor (W-12); the extension's keyboard commands (W-107); Brave and Edge.
- **Tooltips** outside the prompt editor were checked by unit tests and the end-to-end workflows, not looked at by hand.
- **Pausing at the moment a filter is saved:** a pause from the menu in the instant the Inbox is saving a filter can still be undone by that save.
- **Restoring a backup** was not tried on macOS, and undoing a restore has no test.
- **Menu bar icon on a light menu bar** was not looked at; a template image follows the menu bar's colour.
- **Linux:** the files have not been run on a real x86_64 computer or in a desktop session (X11 or Wayland), only emulated in containers. The `.AppImage` was not executed as a file: its contents were unpacked from it and started. An AppImage relies on the font and graphics libraries of a desktop system, and on FUSE to run directly. The Linux files are not signed; check them against the sums above.
- **Windows:** no Windows files. The app compiles for Windows and its Rust tests pass under Wine, but it has never been started on Windows.
- **Firefox:** temporary add-on only until a signed listing exists. Chrome: not on the Chrome Web Store.
- No auto-update, and no Intel macOS build.

## v1.1.9 (2026-12-09)

1.1.9 shows the prompt editor when you open a prompt at the size the app starts with, lets you rename and delete contexts, and gives every screen the tooltips the prompt editor has had since 1.1.6. Use it instead of 1.1.8 on macOS and Linux.

### What's new since v1.1.8

- **The editor is in view.** PromptPro opened at 800 × 600, narrower than the layout that puts the editor beside the prompt list, so clicking a prompt seemed to do nothing: the editor was below the list, out of sight. The window now opens at 1280 × 820, centred. A size you have set yourself is kept. On a narrower window, opening a prompt or clicking **New** scrolls to the editor.
- **Rename and delete contexts.** In the **Contexts** panel, every context except **Default Context** has a pencil and a trash button; double-clicking a name also renames it. Deleting asks first and moves the context's prompts and **Switch by app** rules to **Default Context**, so nothing is lost. Two contexts can no longer share a name, whatever the capitals. Contexts that already share a name keep it until you rename one.
- **Tooltips on every screen.** The Clip Queue, the prompt list, the Text Inspector, the header, the Inspector page and the Deck use the same tooltips as the prompt editor: they appear after a short pause on hover and at once on keyboard focus, Esc closes them, screen readers read them, and **Settings › Tooltips** turns the hover ones off. Buttons that show only an icon now have a name a screen reader can say. A **?** next to **Oldest first** and **Newest first** on the Clip Queue explains which clip is copied next.
- **Keyboard tooltips stay open.** A tooltip shown when Tab moved to a control could close at once if that move scrolled the control into view. It now moves with the control.
- The Clip Queue's merge-with-commas button no longer shows a stray character before **Merge (,)**.

### Files

| Platform | Files |
| --- | --- |
| macOS (Apple Silicon) | `PromptPro_1.1.9_aarch64.dmg`, `PromptPro_1.1.9_aarch64.app.zip`, `promptpro-host-1.1.9-macos-aarch64` |
| Linux (x86_64) | `prompt-pro_1.1.9_amd64.deb`, `prompt-pro_1.1.9_amd64.AppImage` |
| Browser extension | `promptpro-extension-1.1.9.zip` (Chrome: **Load unpacked**; Firefox: temporary add-on) |

`promptpro-cli` is inside the app zip, the disk image and the Linux files; it is not a separate download. No Windows files are attached to this release (see Known gaps). The [install page](docs/manual/install.md) has the steps for each file.

### How the files are built

The v1.1.9 files were built by hand on 2026-12-09 on an Apple Silicon Mac running macOS 26.7.3, from commit `934a4b3` of the development history. That history is not published: this repository's 1.1.9 commit is the tree of that commit with these release notes and the test that checks them added; neither changes app code or what goes into a file. No hosted build exists for this release.

- macOS: `npm ci` and `npm run build:macos` (Tauri CLI 1.6.3) in a clean copy of the commit. The build signs the app bundle with an ad-hoc signature (`codesign` identity `-`). The app zip is `ditto -c -k --keepParent` of the built `PromptPro.app`, and the helper is the `promptpro-host` inside it.
- Linux: `ci/linux/release.sh`, which builds both files from the commit in a `linux/amd64` Ubuntu 22.04 container (Docker 29.10.1, emulated on the Mac) and starts each on a clean Ubuntu 22.04 before it prints their sums.
- The extension zip is the `chrome-extension` folder of the commit.

To check the files:

```bash
gh release download v1.1.9 --repo jacob-adm/promptpro && shasum -a 256 -c SHA256SUMS.txt
```

| File | SHA-256 |
| --- | --- |
| `PromptPro_1.1.9_aarch64.dmg` | `4ef018b4bf18d9c6dd63217fc4a82db4defee7f94d84378fe30d1f29ded6fbb9` |
| `PromptPro_1.1.9_aarch64.app.zip` | `1dfc4046de1db5e6f55a5c618f4bbe9cdfaa5ba815f780e6f45ab7b7ec85341f` |
| `promptpro-host-1.1.9-macos-aarch64` | `bb5c14e73f614aabf5681697b9c1801fc0a44bbb23b90276f5834f013c5958ae` |
| `prompt-pro_1.1.9_amd64.deb` | `85f1d2a6d1ec3916131fc9f55024f3e9cbe00e385582759c085d5dea33f8f8b8` |
| `prompt-pro_1.1.9_amd64.AppImage` | `476ea16d0f1f5d6b9f00031a4fab3faa299cea4b0f59fc70f43aea0223e18e7c` |
| `promptpro-extension-1.1.9.zip` | `614ccef5c603756d70c8febcec93e9039b55ae4c932689ffdd37902f17957f75` |

### Verification

On 2026-12-09, by the gates in [docs/RELEASE_CHECKLIST.md](docs/RELEASE_CHECKLIST.md), all on commit `934a4b3` and none with a check retried: `ci/macos/run.sh` passed 29 of 29 checks on the real macOS app; `ci/e2e/run.sh` passed 87 of 87 workflow checks on the real Linux app (including W-129 and W-130, which check every prompt editor tooltip on hover and on keyboard focus); `ci/linux/run.sh` passed (202 Rust and 449 frontend tests, and the `.deb` installed and started on a clean Ubuntu 22.04, where the installed `promptpro-cli` reported 1.1.9); and `ci/windows/run.sh` passed (the Windows build compiles and its Rust tests pass under Wine; the app is not started).

`codesign --verify --deep --strict` accepts the app as built, the app unpacked from the release zip and the app inside the release disk image. `promptpro-cli` inside the zipped app reports 1.1.9 and refuses an unknown MCP tool with JSON-RPC error -32602.

### Checked on

- macOS 26.7.3, Apple Silicon, 2026-12-09: the automated gates above and the signature checks above.
- Ubuntu 22.04 (in a container with a virtual display), 2026-12-09: the automated gates above. The x86_64 release files, emulated: the `.deb` installed with `apt` and started; the AppImage's contents, unpacked from the release file, started next to a desktop's font and graphics libraries.
- The hand checks in sections 2 to 4 of the release checklist were not run for 1.1.9, and the release's download had not been opened by hand when these notes were written.

### Known gaps

- **Tooltips:** the end-to-end gate checks every prompt editor tooltip in the real Linux app. On the other screens, unit tests check that no native tooltip is left and that every button has a name, and the end-to-end workflows click buttons by those names; the tooltips themselves were not looked at there by hand, on macOS or on Linux.
- **The new window size and context rename and delete** were checked by the automated gates and unit tests, not by hand.
- **The command line program** has not been run on Linux outside a container, and not on Windows. Over MCP, the prompts were checked with test clients and, with 1.1.8, whose command line program is unchanged in 1.1.9, in Claude Code; not in each app the manual names.
- **Hand checks not run for 1.1.9:** on macOS, inserting with Accessibility allowed in an installed copy (W-52), the Deck's shortcut over another app, a prompt hotkey with blanks, the rest of the menu bar menu (W-84) and opening a prompt in an external editor (W-12); on Linux, inserting into another app (W-52), the tray menu (W-84) and the external editor (W-12); the extension's keyboard commands (W-107); Brave and Edge.
- **Pausing at the moment a filter is saved:** a pause from the menu in the instant the Inbox is saving a filter can still be undone by that save.
- **Restoring a backup** was not tried on macOS, and undoing a restore has no test.
- **Menu bar icon on a light menu bar** was not looked at; a template image follows the menu bar's colour.
- **Linux:** the files have not been run on a real x86_64 computer or in a desktop session (X11 or Wayland), only emulated in containers. The `.AppImage` was not executed as a file: its contents were unpacked from it and started. An AppImage relies on the font and graphics libraries of a desktop system, and on FUSE to run directly.
- **Windows:** no Windows files. The app compiles for Windows and its Rust tests pass under Wine (1.1.9 included), but it has never been started on Windows.
- **Not notarized:** the macOS app carries an ad-hoc signature, not a Developer ID. macOS blocks the first launch of a downloaded copy until you choose **Open Anyway** in System Settings › Privacy & Security. Until then, `promptpro-cli` started from a terminal waits without printing anything.
- **Firefox:** temporary add-on only until a signed listing exists. Chrome: not on the Chrome Web Store.
- No auto-update, and no Intel macOS build.

## v1.1.8 (2026-12-09)

1.1.8 makes `promptpro-cli` easier to use from a terminal and from AI apps: your prompts are offered to MCP apps as prompts as well as tools, error messages say what to do next, and piped text and `--set` values behave as you would expect. Use it instead of 1.1.7 on macOS and Linux.

### What's new since v1.1.7

- **Prompts for MCP apps.** `promptpro-cli mcp` now offers every prompt in your library as an MCP prompt, named after its first line, with its blanks as arguments. Apps that show MCP prompts as commands can use them without calling tools. The [Command line](docs/manual/command-line.md) page shows how to set it up in other MCP apps, and how to fill a prompt and pipe it to a model that has no tool calling.
- **Choosing a prompt by its words.** When words match several prompts, the one whose first line starts with them is chosen. An id start under 4 characters says it needs 4.
- **`--set`.** The same name given twice is refused instead of the last one winning silently, and an empty value that replaces a blank's default is pointed out. Values for a blank with choices match regardless of letter case.
- **Piped text.** The one line break that ends piped text is dropped, so `echo text | promptpro-cli use …` no longer adds an empty line.
- **Clearer errors.** Size limits read 1 MiB and 64 KiB; a missing library names its path once. Over MCP, "no prompt matches" says to call `list_prompts`, and an unknown tool is a JSON-RPC error, as the MCP specification lists it.

### Files

| Platform | Files |
| --- | --- |
| macOS (Apple Silicon) | `PromptPro_1.1.8_aarch64.dmg`, `PromptPro_1.1.8_aarch64.app.zip`, `promptpro-host-1.1.8-macos-aarch64` |
| Linux (x86_64) | `prompt-pro_1.1.8_amd64.deb`, `prompt-pro_1.1.8_amd64.AppImage` |
| Browser extension | `promptpro-extension-1.1.8.zip` (Chrome: **Load unpacked**; Firefox: temporary add-on) |

`promptpro-cli` is inside the app zip, the disk image and the Linux files; it is not a separate download. No Windows files are attached to this release (see Known gaps). The [install page](docs/manual/install.md) has the steps for each file.

### How the files are built

The v1.1.8 files were built by hand on 2026-12-09 on an Apple Silicon Mac running macOS 26.7.3, from commit `c1cb500` of the development history. That history is not published: this repository's 1.1.8 commit is the tree of that commit with these release notes and the test that checks them added, a manual section on other MCP apps, a unit test corrected, and changes to the test-runner scripts (a build-cache size limit, Windows tests one at a time); none of these changes app code or what goes into a file. No hosted build exists for this release.

- macOS: `npm ci` and `npm run build:macos` (Tauri CLI 1.6.3) in a clean copy of the commit. The build signs the app bundle with an ad-hoc signature (`codesign` identity `-`). The app zip is `ditto -c -k --keepParent` of the built `PromptPro.app`, and the helper is the `promptpro-host` inside it.
- Linux: `ci/linux/release.sh`, which builds both files from the commit in a `linux/amd64` Ubuntu 22.04 container (Docker 29.8.1, emulated on the Mac) and starts each on a clean Ubuntu 22.04 before it prints their sums.
- The extension zip is the `chrome-extension` folder of the commit.

To check the files:

```bash
gh release download v1.1.8 --repo jacob-adm/promptpro && shasum -a 256 -c SHA256SUMS.txt
```

| File | SHA-256 |
| --- | --- |
| `PromptPro_1.1.8_aarch64.dmg` | `76ebb96e7ead92def945412becbfef5fe779e5e04bf2b44146cf9e7241780153` |
| `PromptPro_1.1.8_aarch64.app.zip` | `be7195a973f3d870ceff828f4d9c0b9bd57fffd0509cf6283b395e16ea5566ee` |
| `promptpro-host-1.1.8-macos-aarch64` | `aa6c4ff027551b08bb55dc48389d8d5c1591fbbfc499ae19c2423fdd5cfd0179` |
| `prompt-pro_1.1.8_amd64.deb` | `c970d46f62d2fbd8bb96d1726a0d7b9ed7ec87c440b3d95261efa8fd221f5a9c` |
| `prompt-pro_1.1.8_amd64.AppImage` | `5092ebd028a6df581ff675fa35d27867f4d94528fd7431056d646f8b7dbd3362` |
| `promptpro-extension-1.1.8.zip` | `91750afc39cdaa7364961eed296dbce91911e208fb1dc8f6cb9aba2ac0a9ff49` |

### Verification

On 2026-12-09, by the gates in [docs/RELEASE_CHECKLIST.md](docs/RELEASE_CHECKLIST.md): `ci/macos/run.sh` passed 29 of 29 checks on the real macOS app, `ci/e2e/run.sh` passed 87 of 87 workflow checks on the real Linux app (including W-129 and W-130, which check every prompt editor tooltip), and `ci/windows/run.sh` passed (the Windows build compiles and its Rust tests pass under Wine; the app is not started), none with a check retried, all on commit `c1cb500`. `ci/linux/run.sh` passed on commit `d3aa0dc`, which adds only the documentation, test and test-runner changes named above (198 Rust and 428 frontend tests, and the `.deb` installed and started on a clean Ubuntu 22.04, where the installed `promptpro-cli` reported 1.1.8). Its first run, on `c1cb500`, failed on one unit test that still expected the Windows runner's old command line; the test was corrected.

`codesign --verify --deep --strict` accepts the app as built, the app unpacked from the release zip and the app inside the release disk image. `promptpro-cli` inside the zipped app reports 1.1.8 and refuses an unknown MCP tool with JSON-RPC error -32602.

### Checked on

- macOS 26.7.3, Apple Silicon, 2026-12-09: the automated gates above and the signature checks above.
- Ubuntu 22.04 (in a container with a virtual display), 2026-12-09: the automated gates above. The x86_64 release files, emulated: the `.deb` installed with `apt` and started; the AppImage's contents, unpacked from the release file, started next to a desktop's font and graphics libraries.
- The hand checks in sections 2 to 4 of the release checklist were not run for 1.1.8, and the release's download was not opened by hand.

### Known gaps

- **The command line program** has not been run on Linux outside a container, and not on Windows. `--clipboard` waiting for input that stays open was checked from a script and an agent's shell, not from an interactive Terminal with nothing piped in. Over MCP, the prompts were checked with test clients, not in each app the manual names.
- **The prompt editor's tooltips** are checked in the real Linux app by the end-to-end gate (each appears on hover and on keyboard focus, inside the window). On macOS they have been looked at by hand only.
- **Hand checks not run for 1.1.8:** on macOS, inserting with Accessibility allowed in an installed copy (W-52), the Deck's shortcut over another app, a prompt hotkey with blanks, the rest of the menu bar menu (W-84) and opening a prompt in an external editor (W-12); on Linux, inserting into another app (W-52), the tray menu (W-84) and the external editor (W-12); the extension's keyboard commands (W-107); Brave and Edge.
- **Pausing at the moment a filter is saved:** a pause from the menu in the instant the Inbox is saving a filter can still be undone by that save.
- **Restoring a backup** was not tried on macOS, and undoing a restore has no test.
- **Menu bar icon on a light menu bar** was not looked at; a template image follows the menu bar's colour.
- **Linux:** the files have not been run on a real x86_64 computer or in a desktop session (X11 or Wayland), only emulated in containers. The `.AppImage` was not executed as a file: its contents were unpacked from it and started. An AppImage relies on the font and graphics libraries of a desktop system, and on FUSE to run directly.
- **Windows:** no Windows files. The app compiles for Windows and its Rust tests pass under Wine (1.1.8 included), but it has never been started on Windows.
- **Not notarized:** the macOS app carries an ad-hoc signature, not a Developer ID. macOS blocks the first launch of a downloaded copy until you choose **Open Anyway** in System Settings › Privacy & Security. Until then, `promptpro-cli` started from a terminal waits without printing anything.
- **Firefox:** temporary add-on only until a signed listing exists. Chrome: not on the Chrome Web Store.
- No auto-update, and no Intel macOS build.

## v1.1.7 (2026-12-09)

1.1.7 fixes how `promptpro-cli` reports secrets and reads the clipboard, asks before a clip is deleted forever from the Recycle Bin, and corrects the install steps for macOS. Use it instead of 1.1.6 on macOS and Linux.

### What's new since v1.1.6

- **`inspect` names every secret.** It named only the first secret of each kind, so a second password further down was not mentioned. It now names each one with its line. Text that matches two rules is named once, under the more specific kind: `token: ghp_…` is a GitHub Token, not also a Password Assignment, and an Anthropic key is not also an OpenAI key. The same applies to `inspect_text` over MCP.
- **One clipboard source for `use`.** Text piped in together with `--clipboard` was dropped without a word; now the command stops and asks for one of them. An empty clipboard filled the prompt with nothing; now it is refused, like empty piped text. With `--clipboard`, the command waits at most a moment for piped text, so a script or an agent whose input stays open does not hang. Over MCP, a prompt that needs the clipboard now says to pass the `clipboard` argument.
- **`--help` for each command.** `promptpro-cli use --help` and the like print that command's options. Before, `--help` was read as a prompt name.
- **Deleting a clip forever asks first.** The Recycle Bin's delete button removed a clip at once; it now asks, as **Clear queue** and **Empty Recycle Bin** already do, and screen readers announce it as **Delete forever**.
- **Install steps.** The [install page](docs/manual/install.md) now shows **Open Anyway** for the disk image and then for the app, and the [Command line](docs/manual/command-line.md) page adds the MCP server for Claude Code in every project (`claude mcp add -s user`).

### Files

| Platform | Files |
| --- | --- |
| macOS (Apple Silicon) | `PromptPro_1.1.7_aarch64.dmg`, `PromptPro_1.1.7_aarch64.app.zip`, `promptpro-host-1.1.7-macos-aarch64` |
| Linux (x86_64) | `prompt-pro_1.1.7_amd64.deb`, `prompt-pro_1.1.7_amd64.AppImage` |
| Browser extension | `promptpro-extension-1.1.7.zip` (Chrome: **Load unpacked**; Firefox: temporary add-on) |

`promptpro-cli` is inside the app zip, the disk image and the Linux files; it is not a separate download. No Windows files are attached to this release (see Known gaps). The [install page](docs/manual/install.md) has the steps for each file.

### How the files are built

The v1.1.7 files were built by hand on 2026-12-09 on an Apple Silicon Mac running macOS 26.7.3, from commit `2aa89e3` of the development history. That history is not published: this repository's 1.1.7 commit is the tree of that commit with these release notes and the test that checks them added; neither changes app code or what goes into a file. No hosted build exists for this release.

- macOS: `npm ci` and `npm run build:macos` (Tauri CLI 1.6.3) in a clean copy of the commit. The build signs the app bundle with an ad-hoc signature (`codesign` identity `-`). The app zip is `ditto -c -k --keepParent` of the built `PromptPro.app`, and the helper is the `promptpro-host` inside it.
- Linux: `ci/linux/release.sh`, which builds both files from the commit in a `linux/amd64` Ubuntu 22.04 container (Docker 29.8.1, emulated on the Mac) and starts each on a clean Ubuntu 22.04 before it prints their sums.
- The extension zip is the `chrome-extension` folder of the commit.

To check the files:

```bash
gh release download v1.1.7 --repo jacob-adm/promptpro && shasum -a 256 -c SHA256SUMS.txt
```

| File | SHA-256 |
| --- | --- |
| `PromptPro_1.1.7_aarch64.dmg` | `e6201cdffbbaef66a323b04e040228035e807ba033fcf75abf3ff3ea43bd0dee` |
| `PromptPro_1.1.7_aarch64.app.zip` | `d69d9b5c76fb9c4e893b17e86ad31cbf6c899db6dd4a640222255bfa9db29967` |
| `promptpro-host-1.1.7-macos-aarch64` | `5b21279a9084c531b60c2f8b76d24e2146b61dc5035281773ac249ddf48bcf65` |
| `prompt-pro_1.1.7_amd64.deb` | `3a52965b95e26404c0cc94ebbc60d3e08967851bfe751d3ba25cc734e249230d` |
| `prompt-pro_1.1.7_amd64.AppImage` | `e17d1f0135a0fb5f07617b87011b6ba68fd588e429d01e8f5e9c1f70b1ab8e03` |
| `promptpro-extension-1.1.7.zip` | `f477abd790431b6c541f739f8064130aac68191964bf95278bff06fe6b2bf927` |

### Verification

On 2026-12-09, by the gates in [docs/RELEASE_CHECKLIST.md](docs/RELEASE_CHECKLIST.md): `ci/linux/run.sh` passed (build, lint, types, dependency audit, 189 Rust and 419 frontend tests, and the `.deb` installed and started on a clean Ubuntu 22.04, where the installed `promptpro-cli` reported 1.1.7 and found a key with `inspect`); `ci/e2e/run.sh` passed 85 of 85 workflow checks on the real Linux app, with no check retried; `ci/macos/run.sh` passed 29 of 29 checks on the real macOS app, with no check retried. All three ran on the files of commit `2aa89e3`, before these release notes were added. The Windows gate was not run for 1.1.7.

The command line fixes: each has a test that runs the built program, and the one for input that stays open fails on the code before the fix (it waited 10 seconds) and passes after it. Before the release build, each fix was tried by hand with the rebuilt program on the same Mac, on a copy of a real library, with the clipboard saved and put back.

`codesign --verify --deep --strict` accepts the app as built, the app unpacked from the release zip and the app inside the release disk image. `promptpro-cli` inside the zipped app reports 1.1.7.

### Checked on

- macOS 26.7.3, Apple Silicon, 2026-12-09: the automated gates above and the signature checks above.
- Ubuntu 22.04 (in a container with a virtual display), 2026-12-09: the automated gates above. The x86_64 release files, emulated: the `.deb` installed with `apt` and started; the AppImage's contents, unpacked from the release file, started next to a desktop's font and graphics libraries.
- The hand checks in sections 2 to 4 of the release checklist were not run for 1.1.7, and the release's download was not opened by hand.

### Known gaps

- **The command line program** has not been run on Linux outside a container, and not on Windows. `--clipboard` waiting for input that stays open was checked from a script and an agent's shell, not from an interactive Terminal with nothing piped in.
- **The prompt editor's tooltips** are covered by unit tests in a simulated browser. Their placement, delay and the **?** popup have not been looked at in the app on the desktop.
- **Hand checks not run for 1.1.7:** on macOS, inserting with Accessibility allowed in an installed copy (W-52), the Deck's shortcut over another app, a prompt hotkey with blanks, the rest of the menu bar menu (W-84) and opening a prompt in an external editor (W-12); on Linux, inserting into another app (W-52), the tray menu (W-84) and the external editor (W-12); the extension's keyboard commands (W-107); Brave and Edge.
- **Pausing at the moment a filter is saved:** a pause from the menu in the instant the Inbox is saving a filter can still be undone by that save.
- **Restoring a backup** was not tried on macOS, and undoing a restore has no test.
- **Menu bar icon on a light menu bar** was not looked at; a template image follows the menu bar's colour.
- **Linux:** the files have not been run on a real x86_64 computer or in a desktop session (X11 or Wayland), only emulated in containers. The `.AppImage` was not executed as a file: its contents were unpacked from it and started. An AppImage relies on the font and graphics libraries of a desktop system, and on FUSE to run directly.
- **Windows:** no Windows files. The app compiled for Windows and its Rust tests passed under Wine for 1.1.6; that was not repeated for 1.1.7, and the app has never been started on Windows.
- **Not notarized:** the macOS app carries an ad-hoc signature, not a Developer ID. macOS blocks the first launch of a downloaded copy until you choose **Open Anyway** in System Settings › Privacy & Security. Until then, `promptpro-cli` started from a terminal waits without printing anything.
- **Firefox:** temporary add-on only until a signed listing exists. Chrome: not on the Chrome Web Store.
- No auto-update, and no Intel macOS build.

## v1.1.6 (2026-12-09)

1.1.6 adds a command line program, `promptpro-cli`, that lists, fills and checks your prompts from a terminal, a script or an AI agent, stops PromptPro from reading the clipboard for prompts that only mention it, and adds tooltips to the prompt editor. Use it instead of 1.1.5 on macOS and Linux.

### What's new since v1.1.5

- **Command line program.** `promptpro-cli` comes with the app: inside `PromptPro.app` on macOS, and as `/usr/bin/promptpro-cli` from the Linux package. `list` shows your prompts, `show` prints one with its blanks, `use` fills the blanks and prints the result (text you pipe in is used as the clipboard), and `inspect` checks text for secrets with the app's rules and exits with status 1 when it finds one. Each takes `--json`. `promptpro-cli mcp` offers the same to AI agents as MCP tools. It opens the library read-only, reads and writes no file named in a prompt, presses no keys, and reads the clipboard only when you add `--clipboard`; as an MCP server it never reads it. The [Command line](docs/manual/command-line.md) page of the manual shows each command and how to set it up.
- **The clipboard is read only when a prompt uses it.** PromptPro read the clipboard while filling any prompt whose text held the word "clipboard", such as "Paste what is on the clipboard here", though nothing in the prompt used it. It now reads it only for a `{{...}}` or `[...]` token that does.
- **Tooltips in the prompt editor.** Its controls explain themselves when you hover over them or move to them with the keyboard, and screen readers announce the text. A tooltip appears after a short pause, never when you click, and closes on Esc, moving away, scrolling or typing. In the editor's **Insert a variable or code** list, a **?** button explains the token buttons and stays open until you close it. **Settings** › **Tooltips** › **Show tooltips on hover** turns hover tooltips off; those on keyboard focus and the **?** help stay. The other screens keep their plain browser tooltips for now.
- **`{{Clipboard}}` in any letter case.** A clipboard token with a capital letter was filled with nothing. It now gets the clipboard, like `{{clipboard}}`.

### Files

| Platform | Files |
| --- | --- |
| macOS (Apple Silicon) | `PromptPro_1.1.6_aarch64.dmg`, `PromptPro_1.1.6_aarch64.app.zip`, `promptpro-host-1.1.6-macos-aarch64` |
| Linux (x86_64) | `prompt-pro_1.1.6_amd64.deb`, `prompt-pro_1.1.6_amd64.AppImage` |
| Browser extension | `promptpro-extension-1.1.6.zip` (Chrome: **Load unpacked**; Firefox: temporary add-on) |

`promptpro-cli` is inside the app zip, the disk image and the Linux files; it is not a separate download. No Windows files are attached to this release (see Known gaps). The [install page](docs/manual/install.md) has the steps for each file.

### How the files are built

The v1.1.6 files were built by hand on 2026-12-09 on an Apple Silicon Mac running macOS 26.7.3, from commit `f0ce918` of the development history. That history is not published: this repository's 1.1.6 commit is the tree of that commit with these release notes, the test that checks them and two lines in the manual added (the setting below, and opening the app once before using `promptpro-cli` on macOS), and with two test-runner scripts (`ci/e2e/run.sh`, `ci/linux/run.sh`) that were changed after the build to cap the memory a run uses; none of these changes app code or what goes into a file. No hosted build exists for this release.

- macOS: `npm ci` and `npm run build:macos` (Tauri CLI 1.6.3) in a clean copy of the commit. The build signs the app bundle with an ad-hoc signature (`codesign` identity `-`). The app zip is `ditto -c -k --keepParent` of the built `PromptPro.app`, and the helper is the `promptpro-host` inside it.
- Linux: `ci/linux/release.sh`, which builds both files from the commit in a `linux/amd64` Ubuntu 22.04 container (Docker 29.8.1, emulated on the Mac) and starts each on a clean Ubuntu 22.04 before it prints their sums.
- The extension zip is the `chrome-extension` folder of the commit.

To check the files:

```bash
gh release download v1.1.6 --repo jacob-adm/promptpro && shasum -a 256 -c SHA256SUMS.txt
```

| File | SHA-256 |
| --- | --- |
| `PromptPro_1.1.6_aarch64.dmg` | `f75620d48b49ebb8b7fae0b5f08762697893ce15a1a92483a5088d5af4bb1a27` |
| `PromptPro_1.1.6_aarch64.app.zip` | `c003d102cec5f2264841984f73eeb2da1779dacb3ecddbdc6766cefd02e605bd` |
| `promptpro-host-1.1.6-macos-aarch64` | `4f08053293fb32e7686903e2f0425cf30f2c309536adb34f82679c16412688cc` |
| `prompt-pro_1.1.6_amd64.deb` | `07ae808a156950783adae81de7cdf8ae5b3baed4849495fca9044ba95b2a93e4` |
| `prompt-pro_1.1.6_amd64.AppImage` | `5637938446992ed8176892cd10745e630ea6e3a4af90ca79590356c7d176cec6` |
| `promptpro-extension-1.1.6.zip` | `00b040ba3a916a40d0026fdbee909b826f1d11148f92827c12a24d786943806a` |

### Verification

On 2026-12-09, by the gates in [docs/RELEASE_CHECKLIST.md](docs/RELEASE_CHECKLIST.md): `ci/linux/run.sh` passed (build, lint, types, dependency audit, 179 Rust and 416 frontend tests, and the `.deb` installed and started on a clean Ubuntu 22.04, where the installed `promptpro-cli` read the running app's library); `ci/e2e/run.sh` passed 85 of 85 workflow checks on the real Linux app, with no check retried; `ci/macos/run.sh` passed 29 of 29 checks on the real macOS app, with no check retried; `ci/windows/run.sh` passed (the Windows build compiles and its 173 Rust tests pass under Wine; the app is not started). All four ran on the files of commit `f0ce918`, before these release notes were added.

The command line program: 31 Rust tests run it against a library made with the app's own code, and each checks that the library file is unchanged afterwards. The macOS gate runs the program inside the built app against the running app's library (W-125 to W-128), and the Linux gate runs the installed program on a clean Ubuntu. Before the release build, Claude Code filled a prompt through `promptpro-cli mcp`, built from the same program code, on the same Mac.

The clipboard: two unit tests failed before the fix (a prompt that only mentions the clipboard read it; `{{Clipboard}}` did not) and pass after it.

`codesign --verify --deep --strict` accepts the app unpacked from the release zip and the app inside the release disk image.

### Checked on

- macOS 26.7.3, Apple Silicon, 2026-12-09: the automated gates above, with the installed Google Chrome and the gates' own Chromium, Firefox and Ladybird; the signature checks above.
- The same Mac, by hand, 2026-12-09: the release's app zip, downloaded with Google Chrome from a server on the same Mac and opened from the downloads folder without moving it, through **Open Anyway**. Before that, macOS held `promptpro-cli` inside the downloaded app when it was started from Terminal; after it, the program ran, listed the library and found a key with `inspect`. After PromptPro was quit and the download removed, the extension's helper still listed the library. `promptpro-cli` from an unpacked copy of the release zip listed, showed and filled prompts in a real library.
- Ubuntu 22.04 (in a container with a virtual display), 2026-12-09: the automated gates above. The x86_64 release files, emulated: the `.deb` installed with `apt` and started; the AppImage's contents, unpacked from the release file, started next to a desktop's font and graphics libraries.
- The other hand checks in sections 2 to 4 of the release checklist were not run for 1.1.6.

### Known gaps

- **The command line program** has not been run on Linux outside a container, and not on Windows. The size limit on a `--set` value cannot be reached on Windows, whose command line is shorter.
- **The prompt editor's tooltips** are covered by unit tests in a simulated browser. Their placement, delay and the **?** popup have not been looked at in the app on the desktop.
- **Hand checks not run for 1.1.6:** on macOS, inserting with Accessibility allowed in an installed copy (W-52), the Deck's shortcut over another app, a prompt hotkey with blanks, the rest of the menu bar menu (W-84) and opening a prompt in an external editor (W-12); on Linux, inserting into another app (W-52), the tray menu (W-84) and the external editor (W-12); the extension's keyboard commands (W-107); Brave and Edge.
- **Pausing at the moment a filter is saved:** a pause from the menu in the instant the Inbox is saving a filter can still be undone by that save.
- **Restoring a backup** was not tried on macOS, and undoing a restore has no test.
- **Menu bar icon on a light menu bar** was not looked at; a template image follows the menu bar's colour.
- **Linux:** the files have not been run on a real x86_64 computer or in a desktop session (X11 or Wayland), only emulated in containers. The `.AppImage` was not executed as a file: its contents were unpacked from it and started. An AppImage relies on the font and graphics libraries of a desktop system, and on FUSE to run directly.
- **Windows:** no Windows files. The app compiles for Windows and its Rust tests pass under Wine, but it has never been started on Windows.
- **Not notarized:** the macOS app carries an ad-hoc signature, not a Developer ID. macOS blocks the first launch of a downloaded copy until you choose **Open Anyway** in System Settings › Privacy & Security. Until then, `promptpro-cli` started from a terminal waits without printing anything.
- **Firefox:** temporary add-on only until a signed listing exists. Chrome: not on the Chrome Web Store.
- No auto-update, and no Intel macOS build.

## v1.1.5 (2026-12-08)

1.1.5 fixes clipboard capture turning on again after you paused it, and keeps the browser extension connected to your library. Use it instead of 1.1.4 on macOS and Linux, and update the extension too.

**If you update from 1.1.3 or earlier and keep prompts as files:** backups made before 1.1.4 can lose prompts when they are restored. Click **Back up now** in **Settings** once after you update; the [1.1.4 release](https://github.com/jacob-adm/promptpro/releases/tag/v1.1.4) explains why.

### What's new since v1.1.4

- **Paused capture stays paused.** If you paused capture from the menu bar or tray menu, the macOS Dock menu or the command line while the Inbox was open, the Inbox kept showing **Capturing**. Saving a privacy filter there then turned capture on again without asking. The Inbox now shows the change, and saving a filter changes only that filter.
- **The extension keeps its connection.** If you opened PromptPro from your downloads, the disk image or an AppImage, the extension could lose your library once that copy was gone. PromptPro now keeps a copy of the extension's helper in its data folder for these cases.
- **Changes made while the app cannot be reached are kept.** Prompts you saved, edited, favourited or deleted in the extension without a connection could be lost or come back. They are now kept in the browser and sent to your library, in order, the next time the extension lists your prompts and can reach it. If you edited the same prompt in the app in the meantime, the browser's edit replaces it. Changes made before this version are not recovered.
- **Save Selection reports a refused save.** It used to say the prompt was saved and keep nothing. It now keeps the prompt and tries again.
- **Favourite in the extension's prompt form** now reaches your library.
- **One permission fewer.** The extension no longer asks for `commands`, which is not a permission. Chrome still warns about `sidebar_action`, a setting only Firefox uses; the warning is harmless.

### Files

| Platform | Files |
| --- | --- |
| macOS (Apple Silicon) | `PromptPro_1.1.5_aarch64.dmg`, `PromptPro_1.1.5_aarch64.app.zip`, `promptpro-host-1.1.5-macos-aarch64` |
| Linux (x86_64) | `prompt-pro_1.1.5_amd64.deb`, `prompt-pro_1.1.5_amd64.AppImage` |
| Browser extension | `promptpro-extension-1.1.5.zip` (Chrome: **Load unpacked**; Firefox: temporary add-on) |

No Windows files are attached to this release (see Known gaps). The [install page](docs/manual/install.md) has the steps for each file.

### How the files are built

The v1.1.5 files were built by hand on 2026-12-08 on an Apple Silicon Mac running macOS 26.7.3, from commit `fee88f6` of the development history. That history is not published: this repository's 1.1.5 commit is the tree of that commit with these release notes and the test that checks them added; they change no app code. No hosted build exists for this release.

- macOS: `npm ci` and `npm run build:macos` (Tauri CLI 1.6.3) in a clean copy of the commit. The build signs the app bundle with an ad-hoc signature (`codesign` identity `-`). The app zip is `ditto -c -k --keepParent` of the built `PromptPro.app`, and the helper is the `promptpro-host` inside it.
- Linux: `ci/linux/release.sh`, which builds both files from the commit in a `linux/amd64` Ubuntu 22.04 container (Docker 29.8.1, emulated on the Mac) and starts each on a clean Ubuntu 22.04 before it prints their sums.
- The extension zip is the `chrome-extension` folder of the commit.

To check the files:

```bash
gh release download v1.1.5 --repo jacob-adm/promptpro && shasum -a 256 -c SHA256SUMS.txt
```

| File | SHA-256 |
| --- | --- |
| `PromptPro_1.1.5_aarch64.dmg` | `fe7f5f0f31af18db69f844a34092c6bb63ff24c7a7dd46178a6d90dcce0e79df` |
| `PromptPro_1.1.5_aarch64.app.zip` | `a113269c115f36a43894b04dcc6206591224cef96caf7265002ba566098e4691` |
| `promptpro-host-1.1.5-macos-aarch64` | `1f95584b2c55103393437fdd8100818834e84748ca020b0d3ef942480537ea99` |
| `prompt-pro_1.1.5_amd64.deb` | `19e600b5be1befd455fb7af1e81fc076d91c9c8f0edaea1f9d85553cd418470a` |
| `prompt-pro_1.1.5_amd64.AppImage` | `9424b1cb3db09f2886cd5d3620272d76abc6b613d2e238a5dbbb831a47fdb2b7` |
| `promptpro-extension-1.1.5.zip` | `81264a76f6ce28b896c27cd983aaaabce7024991a190c2367b6dceb03dcbdff6` |

### Verification

On 2026-12-08, by the gates in [docs/RELEASE_CHECKLIST.md](docs/RELEASE_CHECKLIST.md): `ci/linux/run.sh` passed (build, lint, types, dependency audit, Rust and frontend tests, and the `.deb` installed and started on a clean Ubuntu 22.04); `ci/e2e/run.sh` passed 85 of 85 workflow checks on the real Linux app, after one retry of starting the app; `ci/macos/run.sh` passed 23 of 23 checks on the real macOS app, with no check retried; `ci/windows/run.sh` passed (the Windows build compiles and its 140 Rust tests pass under Wine; the app is not started). All four ran on the files of commit `fee88f6`, before these release notes were added.

Capture: six unit tests of the faults failed before the fix and pass after it. An end-to-end test (W-82) pauses capture from the command line with the Inbox open on the real Linux app, saves the filters, and checks that capture stays paused.

The extension's connection: an end-to-end test (W-91) deletes the folder the Linux app ran from and checks that the helper still answers. Another (W-124) changes prompts in Chromium while the helper is hidden and checks that each change reaches the library once.

`codesign --verify --deep --strict` accepts the app unpacked from the release zip and the app inside the release disk image.

### Checked on

- macOS 26.7.3, Apple Silicon, 2026-12-08: the automated gates above, with the installed Google Chrome and the gates' own Chromium, Firefox and Ladybird; the signature checks above.
- The same Mac, by hand, 2026-12-08: the release's app zip, downloaded with Google Chrome from a server on the same Mac and opened from the downloads folder without moving it, through **Open Anyway**. After PromptPro was quit and the download deleted, the side panel in Chrome still listed the library. With the Inbox open, pausing from the menu bar menu changed the Inbox, and **Save filters** left capture paused.
- Ubuntu 22.04 (in a container with a virtual display), 2026-12-08: the automated gates above. The x86_64 release files, emulated: the `.deb` installed with `apt` and started; the AppImage's contents, unpacked from the release file, started next to a desktop's font and graphics libraries.
- The other hand checks in sections 2 to 4 of the release checklist were not run for 1.1.5.

### Known gaps

- **Hand checks not run for 1.1.5:** on macOS, inserting with Accessibility allowed in an installed copy (W-52), the Deck's shortcut over another app, a prompt hotkey with blanks, the rest of the menu bar menu (W-84) and opening a prompt in an external editor (W-12); on Linux, inserting into another app (W-52), the tray menu (W-84) and the external editor (W-12); the extension's keyboard commands (W-107); Brave and Edge.
- **The extension's connection** was not tried by hand from the disk image or from a mounted AppImage; tests cover the rules for both.
- **Pausing at the moment a filter is saved:** a pause from the menu in the instant the Inbox is saving a filter can still be undone by that save.
- **The side panel's delete question** is checked with the app on Linux, and without the app on Linux and macOS, in Chromium. It was not looked at with two monitors.
- **Restoring a backup** was not tried on macOS, and undoing a restore has no test.
- **First launch of a downloaded copy** was checked with the app zip. The disk image was last checked with 1.1.2; 1.1.5 is signed the same way.
- **Menu bar icon on a light menu bar** was not looked at; a template image follows the menu bar's colour.
- **Linux:** the files have not been run on a real x86_64 computer or in a desktop session (X11 or Wayland), only emulated in containers. The `.AppImage` was not executed as a file: its contents were unpacked from it and started. An AppImage relies on the font and graphics libraries of a desktop system, and on FUSE to run directly.
- **Windows:** no Windows files. The app compiles for Windows and its Rust tests pass under Wine, but it has never been started on Windows.
- **Not notarized:** the macOS app carries an ad-hoc signature, not a Developer ID. macOS blocks the first launch of a downloaded copy until you choose **Open Anyway** in System Settings › Privacy & Security.
- **Firefox:** temporary add-on only until a signed listing exists. Chrome: not on the Chrome Web Store.
- No auto-update, and no Intel macOS build.

## v1.1.4 (2026-12-07)

1.1.4 fixes a fault that could delete prompts again after you restored a backup, and corrects the manual. Use it instead of 1.1.3 on macOS and Linux.

**If you keep prompts as files:** a backup made by 1.1.3 or earlier while **Prompts as files** was on can still lose prompts when it is restored, in any version. Click **Back up now** in **Settings** once after you update, and use backups made from then on.

### What's new since v1.1.3

- **A restored backup keeps its prompts.** A backup made while **Prompts as files** was on remembered the folder and its files. After a restore, PromptPro deleted again every prompt whose file had been deleted since the backup. Backups are now saved with Prompts as files off. Choose the folder again after a restore; that merges the two and deletes nothing.
- **Steps to restore a backup.** The manual's [Settings page](docs/manual/settings.md#restore-a-backup) says how to restore a backup and how to undo it. There is still no restore button.
- **Choice lists in the Command Deck.** A choice list without a default, such as `{{length:short|long}}`, showed its first choice as selected but kept the button disabled until you picked another one. It now starts on the first choice.
- **Deleting a prompt in the extension.** The side panel now asks in the panel itself. It used a browser dialog, which stopped the panel and could open on another monitor, so the panel looked frozen. When the app cannot be reached, the panel now says the prompt was deleted in this browser only, instead of reporting it as deleted. When the app refuses the delete, the prompt stays.
- **The manual is corrected.** It now says that deleting a file in the prompts folder deletes its prompt, and the other way round; that the active clip queue is lost when you quit; how many Inbox items and backups are kept; how to insert from the Command Deck; and how to open the extension's picker and on which sites it opens.

### Files

| Platform | Files |
| --- | --- |
| macOS (Apple Silicon) | `PromptPro_1.1.4_aarch64.dmg`, `PromptPro_1.1.4_aarch64.app.zip`, `promptpro-host-1.1.4-macos-aarch64` |
| Linux (x86_64) | `prompt-pro_1.1.4_amd64.deb`, `prompt-pro_1.1.4_amd64.AppImage` |
| Browser extension | `promptpro-extension-1.1.4.zip` (Chrome: **Load unpacked**; Firefox: temporary add-on) |

No Windows files are attached to this release (see Known gaps). The [install page](docs/manual/install.md) has the steps for each file.

### How the files are built

The v1.1.4 files were built by hand on 2026-12-07 on an Apple Silicon Mac running macOS 26.7.3, from commit `e6b193b` of the development history. That history is not published: this repository's 1.1.4 commit is the tree of that commit with these release notes and the test that checks them added; they change no app code. No hosted build exists for this release.

- macOS: `npm ci` and `npm run build:macos` (Tauri CLI 1.6.3) in a clean copy of the commit. The build signs the app bundle with an ad-hoc signature (`codesign` identity `-`). The app zip is `ditto -c -k --keepParent` of the built `PromptPro.app`, and the helper is the `promptpro-host` inside it.
- Linux: `ci/linux/release.sh`, which builds both files from the commit in a `linux/amd64` Ubuntu 22.04 container (Docker 29.8.1, emulated on the Mac) and starts each on a clean Ubuntu 22.04 before it prints their sums.
- The extension zip is the `chrome-extension` folder of the commit.

To check the files:

```bash
gh release download v1.1.4 --repo jacob-adm/promptpro && shasum -a 256 -c SHA256SUMS.txt
```

| File | SHA-256 |
| --- | --- |
| `PromptPro_1.1.4_aarch64.dmg` | `afa7c73547841d033a43e2532c4e5b92abf8bac2ea06459eb3681d51fe7ad62f` |
| `PromptPro_1.1.4_aarch64.app.zip` | `0596cfd26cc78b82fa6ea7de5e9ce0f0a7c87deb00385716ef18222c3734152c` |
| `promptpro-host-1.1.4-macos-aarch64` | `05b47ee069ee615e45b3ceb98cffbcb0f1fd312e4ee751663d727152ac68f4b4` |
| `prompt-pro_1.1.4_amd64.deb` | `e0cd65026757c384b8963cd2619f15ae2f8da75e290c419cb3d6225bcb67e99c` |
| `prompt-pro_1.1.4_amd64.AppImage` | `43a70b9da3ce4fec3ee8d94842c38be664a7c2a3da6e236ecbbab4894f6fb370` |
| `promptpro-extension-1.1.4.zip` | `861a57f2310e8867d245cfc658468de258f5c68942b6eb3bd313a36d812491d3` |

### Verification

On 2026-12-07, by the gates in [docs/RELEASE_CHECKLIST.md](docs/RELEASE_CHECKLIST.md): `ci/linux/run.sh` passed (build, lint, types, dependency audit, Rust and frontend tests, and the `.deb` installed and started on a clean Ubuntu 22.04); `ci/e2e/run.sh` passed 83 of 83 workflow checks on the real Linux app; `ci/macos/run.sh` passed 23 of 23 checks on the real macOS app, with no check retried; `ci/windows/run.sh` passed (the Windows build compiles and its 139 Rust tests pass under Wine; the app is not started). All four ran on the code of commit `e6b193b` with the release notes and the test that checks them added.

Restoring a backup: an end-to-end test (W-123) follows the manual's steps on the real Linux app with a prompts folder on. A Rust test of the fault failed before the fix and passes after it.

`codesign --verify --deep --strict` accepts the app unpacked from the release zip and the app inside the release disk image.

### Checked on

- macOS 26.7.3, Apple Silicon, 2026-12-07: the automated gates above, with the installed Google Chrome and the gates' own Chromium, Firefox and Ladybird; the signature checks above.
- Ubuntu 22.04 (in a container with a virtual display), 2026-12-07: the automated gates above. The x86_64 release files, emulated: the `.deb` installed with `apt` and started; the AppImage's contents, unpacked from the release file, started next to a desktop's font and graphics libraries.
- The hand checks in sections 2 to 4 of the release checklist were not run for 1.1.4.

### Known gaps

- **Hand checks not run for 1.1.4:** on macOS, inserting with Accessibility allowed in an installed copy (W-52), the Deck's shortcut over another app, a prompt hotkey with blanks, the menu bar menu (W-84) and opening a prompt in an external editor (W-12); on Linux, inserting into another app (W-52), the tray menu (W-84) and the external editor (W-12); the extension's keyboard commands (W-107); Brave and Edge.
- **The extension can lose the app** if you open PromptPro from a download folder, the disk image or an AppImage. PromptPro then registers the extension's helper at a temporary place, and the extension cannot reach your library once that place is gone. On macOS, drag PromptPro to Applications before you open it, and start it from there once to register the helper again. On Linux, use the `.deb`, or keep the AppImage running while you use the extension.
- **The side panel's delete question** is checked with the app on Linux, and without the app on Linux and macOS, in Chromium. It was not looked at with two monitors.
- **Restoring a backup** was not tried on macOS, and undoing a restore has no test.
- **First launch of a downloaded copy** was checked with the 1.1.2 disk image and not repeated; 1.1.4 is signed the same way.
- **Menu bar icon on a light menu bar** was not looked at; a template image follows the menu bar's colour.
- **Linux:** the files have not been run on a real x86_64 computer or in a desktop session (X11 or Wayland), only emulated in containers. The `.AppImage` was not executed as a file: its contents were unpacked from it and started. An AppImage relies on the font and graphics libraries of a desktop system, and on FUSE to run directly.
- **Windows:** no Windows files. The app compiles for Windows and its Rust tests pass under Wine, but it has never been started on Windows.
- **Not notarized:** the macOS app carries an ad-hoc signature, not a Developer ID. macOS blocks the first launch of a downloaded copy until you choose **Open Anyway** in System Settings › Privacy & Security.
- **Firefox:** temporary add-on only until a signed listing exists. Chrome: not on the Chrome Web Store.
- No auto-update, and no Intel macOS build.

## v1.1.3 (2026-12-07)

**Correction (2026-12-07):** a backup made by 1.1.3 or earlier while **Prompts as files** was on can lose prompts again after it is restored; see the 1.1.4 section.

1.1.3 fixes the macOS menu bar icon. Use it instead of 1.1.2 on macOS; the Linux files and the extension behave as in 1.1.2.

### What's new since v1.1.2

- **The macOS menu bar icon is the PromptPro mark.** In 1.1.2 and earlier it was a solid square: the full-colour app icon was used as a menu bar template image, and macOS draws a template from its outline alone. The macOS build now has its own outline image. The Linux tray icon is unchanged.

### Files

| Platform | Files |
| --- | --- |
| macOS (Apple Silicon) | `PromptPro_1.1.3_aarch64.dmg`, `PromptPro_1.1.3_aarch64.app.zip`, `promptpro-host-1.1.3-macos-aarch64` |
| Linux (x86_64) | `prompt-pro_1.1.3_amd64.deb`, `prompt-pro_1.1.3_amd64.AppImage` |
| Browser extension | `promptpro-extension-1.1.3.zip` (Chrome: **Load unpacked**; Firefox: temporary add-on) |

No Windows files are attached to this release (see Known gaps). The [install page](docs/manual/install.md) has the steps for each file.

### How the files are built

The v1.1.3 files were built by hand on 2026-12-07 on an Apple Silicon Mac running macOS 26.7.3, from commit `730b721` of the development history. That history is not published: this repository's 1.1.3 commit is the tree of that commit with these release notes added; they change no app code. No hosted build exists for this release.

- macOS: `npm ci` and `npm run build:macos` (Tauri CLI 1.6.3) in a clean copy of the commit. The build signs the app bundle with an ad-hoc signature (`codesign` identity `-`). The app zip is `ditto -c -k --keepParent` of the built `PromptPro.app`, and the helper is the `promptpro-host` inside it.
- Linux: `ci/linux/release.sh`, which builds both files from the commit in a `linux/amd64` Ubuntu 22.04 container (Docker 29.8.1, emulated on the Mac) and starts each on a clean Ubuntu 22.04 before it prints their sums.
- The extension zip is the `chrome-extension` folder of the commit.

To check the files:

```bash
gh release download v1.1.3 --repo jacob-adm/promptpro && shasum -a 256 -c SHA256SUMS.txt
```

| File | SHA-256 |
| --- | --- |
| `PromptPro_1.1.3_aarch64.dmg` | `a776e66f3f58872f7575aa273203d5ae23b92b27c0dba9c81bcfaf608dc84f25` |
| `PromptPro_1.1.3_aarch64.app.zip` | `1d44be3035457f3cedb2a962bbe96015812b1f8db28a97bb6982754867168543` |
| `promptpro-host-1.1.3-macos-aarch64` | `3457356009538e8090d23cb563635538abae9663cd5312fc99df6b5df6accff1` |
| `prompt-pro_1.1.3_amd64.deb` | `dc0daa76f4871277b6d128c2063358c2f19ff2ac5489ea59154a5ac766fff47c` |
| `prompt-pro_1.1.3_amd64.AppImage` | `e9972f160592fbcfe4742fc0545e6c31b785bf77da18fc228b47d5fbf635b81d` |
| `promptpro-extension-1.1.3.zip` | `3c924b5b5ce63741a81f7acc435d821e81ac584060982a35d5fe00bd451efa7b` |

### Verification

On commit `730b721`, run on 2026-12-07 by the gates in [docs/RELEASE_CHECKLIST.md](docs/RELEASE_CHECKLIST.md): `ci/linux/run.sh` passed (build, lint, types, dependency audit, Rust and frontend tests, and the `.deb` installed and started on a clean Ubuntu 22.04); `ci/e2e/run.sh` passed 82 of 82 workflow checks on the real Linux app; `ci/macos/run.sh` passed 23 of 23 checks on the real macOS app, with no check retried; `ci/windows/run.sh` passed (the Windows build compiles and its 138 Rust tests pass under Wine; the app is not started). The Linux and macOS gates ran on the change before it was merged; its files are identical to the commit's.

The menu bar icon: the app built from the change was started and its menu bar item captured; it shows the mark in the menu bar's colour. The capture was on a dark menu bar.

`codesign --verify --deep --strict` accepts the app unpacked from the release zip and the app inside the release disk image.

Two gaps listed for 1.1.2 are closed:

- **Command Deck from the Dock menu (W-100).** The failure was a disturbed desktop, not the app. With nobody using the machine, the window checks passed 10 of 10 runs on the 1.1.2 app, and the whole macOS gate passed on the 1.1.3 code as above. With another app made to take focus every two seconds during the run, the same checks fail. The macOS gate needs a desktop nobody is using.
- **First launch of a downloaded copy.** The 1.1.2 disk image was downloaded with Chrome from the release page and the app opened: macOS showed "Apple could not verify", and **Open Anyway** in System Settings › Privacy & Security started the app. 1.1.3 is signed the same way; this was not repeated with the 1.1.3 file.

### Checked on

- macOS 26.7.3, Apple Silicon, 2026-12-07: the automated gates above, with the gates' own Chrome, Firefox and Ladybird; the menu bar, signature and first-launch checks above.
- Ubuntu 22.04 (x86_64, emulated, in a container with a virtual display), 2026-12-07: the automated gates above; the release `.deb` installed with `apt` and started; the AppImage's contents, unpacked from the release file, started next to a desktop's font and graphics libraries.
- The hand checks in sections 2 to 4 of the release checklist were not run for 1.1.3.

### Known gaps

- **Hand checks not run for 1.1.3:** on macOS, inserting with Accessibility allowed in an installed copy (W-52), the Deck's shortcut over another app, a prompt hotkey with blanks, the menu bar menu (W-84) and opening a prompt in an external editor (W-12); on Linux, inserting into another app (W-52), the tray menu (W-84) and the external editor (W-12); the extension's keyboard commands (W-107); Brave and Edge.
- **Menu bar icon on a light menu bar** was not looked at; a template image follows the menu bar's colour.
- **Linux:** the files have not been run on a real x86_64 computer or in a desktop session (X11 or Wayland), only emulated in containers. The `.AppImage` was not executed as a file: its contents were unpacked from it and started. An AppImage relies on the font and graphics libraries of a desktop system, and on FUSE to run directly.
- **Windows:** no Windows files. The app compiles for Windows and its Rust tests pass under Wine, but it has never been started on Windows.
- **Not notarized:** the macOS app carries an ad-hoc signature, not a Developer ID. macOS blocks the first launch of a downloaded copy until you choose **Open Anyway** in System Settings › Privacy & Security.
- **Firefox:** temporary add-on only until a signed listing exists. Chrome: not on the Chrome Web Store.
- No auto-update, and no Intel macOS build.

## v1.1.2 (2026-12-07)

**Correction (2026-12-07):** the macOS menu bar icon of 1.1.2 is a solid square; use 1.1.3 on macOS. The two macOS gaps listed below (the Command Deck from the Dock menu, and the first launch) were closed after this release; see the 1.1.3 section.

1.1.2 fixes the macOS download. Use it instead of 1.1.1 on macOS; the Linux files and the extension behave as in 1.1.1.

### What's new since v1.1.1

- **The downloaded macOS app opens.** The 1.1.1 app was not signed as a whole bundle, so macOS reported a downloaded copy as damaged and offered no way to open it. The 1.1.2 app is signed as a whole bundle with an ad-hoc signature. macOS still warns, because the app is not notarized, but it now offers **Open Anyway** in System Settings › Privacy & Security.
- **The macOS gate checks the signature.** It stops before its workflow checks if the built app's signature does not verify.
- **Install steps corrected.** The README and the [install page](docs/manual/install.md) describe the **Open Anyway** route.

### Files

| Platform | Files |
| --- | --- |
| macOS (Apple Silicon) | `PromptPro_1.1.2_aarch64.dmg`, `PromptPro_1.1.2_aarch64.app.zip`, `promptpro-host-1.1.2-macos-aarch64` |
| Linux (x86_64) | `prompt-pro_1.1.2_amd64.deb`, `prompt-pro_1.1.2_amd64.AppImage` |
| Browser extension | `promptpro-extension-1.1.2.zip` (Chrome: **Load unpacked**; Firefox: temporary add-on) |

No Windows files are attached to this release (see Known gaps). The [install page](docs/manual/install.md) has the steps for each file.

### How the files are built

The v1.1.2 files were built by hand on 2026-12-07 on an Apple Silicon Mac running macOS 26.7.3, from commit `199a563` of the development history. That history is not published: this repository's 1.1.2 commit is the tree of that commit with these release notes added; they change no app code. No hosted build exists for this release.

- macOS: `npm ci` and `npm run build:macos` (Tauri CLI 1.6.3) in a clean copy of the commit. The build signs the app bundle with an ad-hoc signature (`codesign` identity `-`). The app zip is `ditto -c -k --keepParent` of the built `PromptPro.app`, and the helper is the `promptpro-host` inside it.
- Linux: `ci/linux/release.sh`, which builds both files from the commit in a `linux/amd64` Ubuntu 22.04 container (Docker 29.8.1, emulated on the Mac) and starts each on a clean Ubuntu 22.04 before it prints their sums.
- The extension zip is the `chrome-extension` folder of the commit.

To check the files:

```bash
gh release download v1.1.2 --repo jacob-adm/promptpro && shasum -a 256 -c SHA256SUMS.txt
```

| File | SHA-256 |
| --- | --- |
| `PromptPro_1.1.2_aarch64.dmg` | `3c9e88fe9fd4b2ecece833dc7725402a55afa270be08c863fd00a86cad1917f3` |
| `PromptPro_1.1.2_aarch64.app.zip` | `b632a9dfb6f503850b57f49a2807e84c680b257f2f9b5594db92ef994757dd23` |
| `promptpro-host-1.1.2-macos-aarch64` | `02e6a496255e366c0fe4947b4bd821e46d740201d6859e198059da2e71da648c` |
| `prompt-pro_1.1.2_amd64.deb` | `f4f3800817476ddce0b2c27962194658befe68929e4b41974ee2ee16475dc4ab` |
| `prompt-pro_1.1.2_amd64.AppImage` | `949edea45ad297c398e5403602f6494fdfe73e21994e91296c22194d1b0a49bc` |
| `promptpro-extension-1.1.2.zip` | `73759c96eb46d1e1fc9cc468257992df782e1616862ce32808c2a284c46fa800` |

### Verification

On commit `199a563`, run on 2026-12-07 by the gates in [docs/RELEASE_CHECKLIST.md](docs/RELEASE_CHECKLIST.md): `ci/linux/run.sh` passed (build, lint, types, dependency audit, Rust and frontend tests, and the `.deb` installed and started on a clean Ubuntu 22.04); `ci/e2e/run.sh` passed 82 of 82 workflow checks on the real Linux app; `ci/windows/run.sh` passed (the Windows build compiles and its 138 Rust tests pass under Wine; the app is not started). The Linux and macOS gates ran on the change before it was merged; its files are identical to the commit's.

`ci/macos/run.sh` passed 22 of 23 checks on the real macOS app. The failing check is W-100: after a click into another app, the Command Deck did not open again from the Dock menu. The same check fails the same way on the 1.1.1 code on the same desktop, and it passed on the 1.1.1 release commit earlier the same day, so the signing change did not cause it; its cause is not known (see Known gaps).

The signing fix itself: `codesign --verify --deep --strict` accepts the app unpacked from the release zip and the app inside the release disk image. With a download mark (`com.apple.quarantine`) set on the app by hand, macOS reported the 1.1.1 app as damaged, and showed "Apple could not verify" for an app built from the same code as 1.1.2.

### Checked on

- macOS 26.7.3, Apple Silicon, 2026-12-07: the automated gates above, with the gates' own Chrome, Firefox and Ladybird; the signature and download-mark checks above.
- Ubuntu 22.04 (x86_64, emulated, in a container with a virtual display), 2026-12-07: the automated gates above; the release `.deb` installed with `apt` and started; the AppImage's contents, unpacked from the release file, started next to a desktop's font and graphics libraries.
- The hand checks in sections 2 to 4 of the release checklist were not run for 1.1.2.

### Known gaps

- **Command Deck from the Dock menu (W-100):** in the macOS gate the Deck did not open again from the Dock menu after a click into another app. Whether this happens in everyday use is not known. The Deck's keyboard shortcut is another way to open it.
- **First launch on macOS not completed by hand:** the **Open Anyway** route was not clicked through to a running app, and the files were not downloaded through a browser from the release page; the download mark was set by hand.
- **Hand checks not run for 1.1.2:** on macOS, inserting with Accessibility allowed in an installed copy (W-52), the Deck's shortcut over another app, a prompt hotkey with blanks, the menu bar menu (W-84) and opening a prompt in an external editor (W-12); on Linux, inserting into another app (W-52), the tray menu (W-84) and the external editor (W-12); the extension's keyboard commands (W-107); Brave and Edge.
- **Linux:** the files have not been run on a real x86_64 computer or in a desktop session (X11 or Wayland), only emulated in containers. The `.AppImage` was not executed as a file: its contents were unpacked from it and started. An AppImage relies on the font and graphics libraries of a desktop system, and on FUSE to run directly.
- **Windows:** no Windows files. The app compiles for Windows and its Rust tests pass under Wine, but it has never been started on Windows.
- **Not notarized:** the macOS app carries an ad-hoc signature, not a Developer ID. macOS blocks the first launch of a downloaded copy until you choose **Open Anyway** in System Settings › Privacy & Security.
- **Firefox:** temporary add-on only until a signed listing exists. Chrome: not on the Chrome Web Store.
- No auto-update, and no Intel macOS build.

## v1.1.1 (2026-12-07)

**Correction (2026-12-07):** macOS reports a downloaded copy of the 1.1.1 app as damaged and does not open it. Use 1.1.2 on macOS. The first-launch advice under Known gaps below is wrong for this version.

1.1.1 is the first release published from this repository. The files of the earlier versions below were not published here, so the download commands and build links in their sections do not resolve.

### What's new since v1.1.0

- **Linux files.** This release ships a `.deb` and an AppImage for x86_64. The `.deb` now asks for `libxdo3`, the library the app loads at start; without it the app did not start on a clean Ubuntu 22.04.
- **A manual.** The user guide is now a [manual](docs/manual/README.md) with a home page and one page per part of the app, including an install page. The export and import page documents the export file's format.
- **Repository documents.** [SECURITY.md](SECURITY.md) says how PromptPro keeps your data contained and how to report a vulnerability; [CONTRIBUTING.md](CONTRIBUTING.md) says what a change needs.
- **Source tidied for publication.** Unused scaffolding and dependencies are gone. The app behaves as 1.1.0 does.

### Files

| Platform | Files |
| --- | --- |
| macOS (Apple Silicon) | `PromptPro_1.1.1_aarch64.dmg`, `PromptPro_1.1.1_aarch64.app.zip`, `promptpro-host-1.1.1-macos-aarch64` |
| Linux (x86_64) | `prompt-pro_1.1.1_amd64.deb`, `prompt-pro_1.1.1_amd64.AppImage` |
| Browser extension | `promptpro-extension-1.1.1.zip` (Chrome: **Load unpacked**; Firefox: temporary add-on) |

No Windows files are attached to this release (see Known gaps). The [install page](docs/manual/install.md) has the steps for each file.

### How the files are built

The v1.1.1 files were built by hand on 2026-12-07 on an Apple Silicon Mac running macOS 26.7.3, from commit `780b16b` of the development history. That history is not published: this repository starts from the tree of that commit, with these release notes and later documentation changes (the README and the developer guide) added; they change no app code. No hosted build exists for this release.

- macOS: `npm ci` and `npm run build:macos` (Tauri CLI 1.6.3) in a clean copy of the commit. The app zip is `ditto -c -k --keepParent` of the built `PromptPro.app`, and the helper is the `promptpro-host` inside it.
- Linux: `ci/linux/release.sh`, which builds both files from the commit in a `linux/amd64` Ubuntu 22.04 container (Docker 29.8.1, emulated on the Mac) and starts each on a clean Ubuntu 22.04 before it prints their sums.
- The extension zip is the `chrome-extension` folder of the commit.

To check the files:

```bash
gh release download v1.1.1 --repo jacob-adm/promptpro && shasum -a 256 -c SHA256SUMS.txt
```

| File | SHA-256 |
| --- | --- |
| `PromptPro_1.1.1_aarch64.dmg` | `74b015c527a48fd96c1ff8e59e500f02e7645fca87278de0fddc63a31e19d715` |
| `PromptPro_1.1.1_aarch64.app.zip` | `28e283ea520e7ee8d8a608e0af557d81eed183f07ab654da37e8a18e697bfcb1` |
| `promptpro-host-1.1.1-macos-aarch64` | `e742e1a475158ad3ede009090ee37b19d5eb60d95b6db9fa6b2638d9810854d2` |
| `prompt-pro_1.1.1_amd64.deb` | `2b74dfb6873b34eb90c1841f2b57b893b690e0e32eedad525dd8e9265d89e1b1` |
| `prompt-pro_1.1.1_amd64.AppImage` | `6b2c914d9ab77ccb58729ef655d32b4de343e27686bd891b693e4f9d1f99890f` |
| `promptpro-extension-1.1.1.zip` | `7163760410af6e62a99d456a4e381c87b2059b0907c86d2a5babc6fbfa2935ae` |

### Verification

On commit `780b16b`, run on 2026-12-07 by the gates in [docs/RELEASE_CHECKLIST.md](docs/RELEASE_CHECKLIST.md): `ci/linux/run.sh` passed (build, lint, types, dependency audit, Rust and frontend tests, and the `.deb` installed and started on a clean Ubuntu 22.04); `ci/e2e/run.sh` passed 82 of 82 workflow checks on the real Linux app; `ci/macos/run.sh` passed 23 of 23 checks on the real macOS app on its second run (on the first, the four checks of one test file failed in their shared setup, which did not find the app's window while the Linux builds were running on the same machine); `ci/windows/run.sh` passed (the Windows build compiles and its 138 Rust tests pass under Wine; the app is not started).

### Checked on

- macOS 26.7.3, Apple Silicon, 2026-12-07: the automated gates above, with the gates' own Chrome, Firefox and Ladybird.
- Ubuntu 22.04 (x86_64, emulated, in a container with a virtual display), 2026-12-07: the automated gates above; the release `.deb` installed with `apt` and started; the AppImage's contents, unpacked from the release file, started next to a desktop's font and graphics libraries.
- The hand checks in sections 2 to 4 of the release checklist were not run for 1.1.1.

### Known gaps

- **Hand checks not run for 1.1.1:** on macOS, inserting with Accessibility allowed in an installed copy (W-52), the Deck's shortcut over another app, a prompt hotkey with blanks, the menu bar menu (W-84) and opening a prompt in an external editor (W-12); on Linux, inserting into another app (W-52), the tray menu (W-84) and the external editor (W-12); the extension's keyboard commands (W-107); Brave and Edge.
- **Linux:** the files have not been run on a real x86_64 computer or in a desktop session (X11 or Wayland), only emulated in containers. The `.AppImage` was not executed as a file: its contents were unpacked from it and started. An AppImage relies on the font and graphics libraries of a desktop system, and on FUSE to run directly.
- **Windows:** no Windows files. The app compiles for Windows and its Rust tests pass under Wine, but it has never been started on Windows.
- **Not signed or notarized:** Gatekeeper warns on first launch of a downloaded copy; right-click the app and choose **Open**.
- **Firefox:** temporary add-on only until a signed listing exists. Chrome: not on the Chrome Web Store.
- No auto-update, and no Intel macOS build.

## v1.1.0 (2026-11-28)

### What's new since v1.0.0

- **Security audit fixes** ([docs/security-audit-2026-11.md](docs/security-audit-2026-11.md), findings S-01 to S-11). Approving a prompt that reads or writes files or presses Enter now covers what its included prompts do, so a changed included prompt asks again. Writing into a protected place (outside your home and temp folders, hidden folders, start-up items) needs its own confirmation. The extension's background answers only PromptPro's own pages. Dependency advisories are cleared and the build checks npm and Rust advisories. Placeholder encryption commands are gone. Save, export and import dialogs are opened by the app itself, not by the window.
- **Hidden characters.** Zero-width, direction and tag characters are shown as `⟦U+…⟧` in the picker, the side panel, the Command Deck and the prompt editor, with **Strip and insert** or **Insert as is**. Imports and folder sync name the prompts that bring them in. You can choose to strip them without asking per site in the extension and per route in the app (Settings › Hidden characters).
- **Firefox.** The extension runs in Firefox 128 or later, with Firefox's sidebar in place of the side panel. The app registers its helper for Firefox too. The extension is not on addons.mozilla.org yet: load it from `about:debugging` › **This Firefox** › **Load Temporary Add-on…** (Firefox removes it when it quits).
- **Fix: inserting from the Command Deck on macOS no longer stops the app.** The keyboard layout lookup now runs where macOS requires it. Without Accessibility permission, the Deck comes back and says so; the prompt is on the clipboard.
- **Command Deck and capture.** The Deck asks for a prompt's blanks before inserting, also when a hotkey or the tray uses the prompt; it can be dragged and goes away when you click elsewhere. Clipboard capture asks before it starts, skips clips a password manager marks private, and detects secrets in copied text. Unsaved edits survive quitting.
- **Extension.** Works without the desktop app, from its own storage. The in-page picker runs in a frame the page cannot read. Save Selection saves nothing on bank, password manager and sign-in sites, or on sites you add. The open side panel shows prompts saved elsewhere.
- **Checked in more browsers.** On macOS the gates now run the extension in the installed Google Chrome and in Firefox, and insert from the Command Deck into the Ladybird browser.

### Files

| Platform | Files |
| --- | --- |
| macOS (Apple Silicon) | `PromptPro_1.1.0_aarch64.dmg`, `PromptPro_1.1.0_aarch64.app.zip`, `promptpro-host-1.1.0-macos-aarch64` |
| Browser extension | `promptpro-extension-1.1.0.zip` (Chrome: **Load unpacked**; Firefox: temporary add-on) |

No Linux or Windows files are attached to this release (see Known gaps).

### How the files are built

The v1.1.0 files were built by hand on 2026-11-28 on an Apple Silicon Mac running macOS 26.7.3, from commit `367204d`, with `npm ci` and `npm run build:macos` (Tauri CLI 1.6.3). No CI build exists for this release. The release notes were added after that commit; they change no code. The app zip is `ditto -c -k --keepParent` of the built `PromptPro.app`, the helper is the `promptpro-host` inside it, and the extension zip is the `chrome-extension` folder of that commit. To check the files:

```bash
gh release download v1.1.0 --repo jacob-adm/promptpro && shasum -a 256 -c SHA256SUMS.txt
```

| File | SHA-256 |
| --- | --- |
| `PromptPro_1.1.0_aarch64.dmg` | `dc5133f0a9fbcaebd11b5f3d5547f240c2ea2e3f8601899e7fb4502b7463b6c7` |
| `PromptPro_1.1.0_aarch64.app.zip` | `8b94c815df0a472c709018aee6b94f167bce9d311b11910151dca11ac133cc4c` |
| `promptpro-host-1.1.0-macos-aarch64` | `1d9984c8aedd427eb10feb23ee0a55e4951ca5e9e1df3c8d65441165b38f3219` |
| `promptpro-extension-1.1.0.zip` | `a706ab6ef27029e638ed1b07898c42c4811101cea87ee104ac98ad71af47b925` |

### Verification

On commit `367204d`, run on 2026-11-28 by the gates in [docs/RELEASE_CHECKLIST.md](docs/RELEASE_CHECKLIST.md): `ci/linux/run.sh` passed (build, lint, types, dependency audit, Rust and frontend tests); `ci/e2e/run.sh` passed 82 of 82 workflow checks on the real Linux app; `ci/macos/run.sh` passed 23 of 23 checks on the real macOS app.

### Checked on

- macOS 26.7.3, Apple Silicon, 2026-11-28: the automated gates above, with the gates' own Chrome 158, Firefox 161 and Ladybird 2026.48.0.
- The hand checks in sections 2 to 4 of the release checklist were not run for 1.1.0.

### Known gaps

- **Hand checks not run for 1.1.0:** on macOS, inserting with Accessibility allowed in an installed copy (W-52), the Deck's shortcut over another app, a prompt hotkey with blanks, the menu bar menu (W-84) and opening a prompt in an external editor (W-12); the extension's keyboard commands (W-107); Brave and Edge.
- **Linux:** no Linux files in this release; the Linux gates passed, but no Linux build was made by hand and the Linux hand checks were not run.
- **Windows:** not built or tested. The Firefox helper registration for Windows is written but has never run.
- **Not signed or notarized:** Gatekeeper warns on first launch of a downloaded copy; right-click the app and choose **Open**.
- **Firefox:** temporary add-on only until a signed listing exists. Chrome: not on the Chrome Web Store.
- No auto-update, and no Intel macOS build.

## v1.0.0

PromptPro is an offline-first macOS and Linux prompt manager. It ships with a Chrome extension that reads and writes the same prompt library.

### What's included

- **Desktop app (Tauri):** system tray, global hotkeys, local SQLite storage, prompt versioning with restore, libraries and categories, favorites, and a prompt experiment (A/B) workspace.
- **Template engine:** variables with choices, pipe filters, sub-prompt inclusion, and `[PROMPT=…]` / `[DATE=…]` / `[MIMIC DELAY=…]` directives.
- **Clip queue and text inspector:** a multi-clip queue, plus JSON/URL decode and transform tools.
- **Security:** a sensitive-content guard that blocks API keys (`sk-…`, `ghp_…`, `AKIA…`), bearer tokens, JWTs and private keys during substitution, and a Privacy page with a secret check.
- **Chrome extension (Manifest V3):** a quick palette (`Cmd+Shift+K` on macOS, `Alt+Shift+K` elsewhere), a side panel (`Cmd+Shift+P` on macOS, `Alt+Shift+P` elsewhere), right-click save, and an Insert button that types a prompt into the text box you last clicked on the page. Insertion into specific sites is not covered by an automated test yet.
- **Native messaging host (`promptpro-host`):** connects the extension to the desktop app over stdio with length-prefixed JSON. It opens no network ports.

### Artifacts

| Platform | Files |
| --- | --- |
| macOS (Apple Silicon) | `PromptPro.app`, `PromptPro_1.0.0_aarch64.dmg`, `promptpro-host` |
| Linux (x86_64) | `.deb`, `.AppImage`, `promptpro-host` |
| Chrome | `promptpro-extension-1.0.0.zip` (load unpacked) |

### How the files are built

The files attached to the v1.0.0 draft release were built on 2026-11-07 by GitHub Actions run [42328002312](https://github.com/jacob-adm/promptpro/actions/runs/42328002312), from commit `c784339`, the commit the `v1.0.0` tag points to, with the `.github/workflows/ci.yml` of that commit (Linux files on Ubuntu 22.04, macOS files on a macOS runner). The SHA-256 sums in the release's `SHA256SUMS.txt` match that run's uploaded artifacts byte for byte (checked on 2026-11-25). The release is a draft, so only people with write access to the repository can download its files. To check it, while the run's artifacts are kept (until 2027-02-05):

```bash
gh release download v1.0.0 --repo jacob-adm/promptpro && shasum -a 256 -c SHA256SUMS.txt
gh run download 42328002312 --repo jacob-adm/promptpro --dir run && find run -type f -exec shasum -a 256 {} +
```

No GitHub Actions run has succeeded since 2026-11-13, and recent runs fail within seconds without starting a job (GitHub reports a billing problem on the account), so no CI build exists for any commit after that date. The v1.1.0 files were built by hand; see that release's section above.


### Installation

1. Install the desktop app from the `.dmg` (macOS), or from the `.deb` or `.AppImage` (Linux).
2. Start PromptPro once. It registers the helper the extension uses.
3. In Chrome, go to `chrome://extensions`, enable Developer mode, choose **Load unpacked**, and select the unzipped extension folder.

### Known limitations

- The macOS builds are not code-signed or notarized, so Gatekeeper will warn on first launch. Right-click the app and choose **Open**.
- There is no auto-update. Install new versions manually.
- There is no Intel macOS build in this release.
- The extension is not published on the Chrome Web Store.

### Verification

At release: 229 frontend tests (42 test files), 97 Rust tests (lib, app, and native host), zero ESLint errors, and a clean TypeScript build. End-to-end verified workflows are tracked in [`docs/workflows.md`](docs/workflows.md).

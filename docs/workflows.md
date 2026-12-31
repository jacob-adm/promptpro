# PromptPro workflows

Every thing a person can do with PromptPro, and how we know it works.

| Status | Meaning |
| :--- | :--- |
| `verified` | An end-to-end test drives the real, built app through it on every run of `ci/e2e/run.sh` (Linux), or of `ci/macos/run.sh` for tests under `tests/macos`. Evidence names the test file. |
| `manual` | Cannot run in the Linux end-to-end tests (Evidence says why). Checked by hand or with AppleScript on macOS. |
| `untested` | Not proven yet. The user manual gives no ID for it. |

`tests/unit/workflowInventory.test.ts` fails if a `verified` row has no test with its ID, or a test ID has no `verified` row.

## How the end-to-end tests run

`ci/e2e/run.sh` builds PromptPro, starts it under a virtual display (Xvfb) with an empty home folder, and drives it through `tauri-driver` (WebDriver). The webview, React, the Rust backend and the SQLite file are all real. One limit: WebKitGTK's driver cannot send OS-level clicks or keystrokes into a window without a window manager, so the tests fall back to DOM events on the same element, and checks that typing landed. Three things are retried, each printed as `# retried: ...` in the test output so a run that needed one says so: a click covered by a toast (wait for it to close, once), an element re-rendered between being found and being clicked (find it again, up to three times), and starting the app when the driver does not answer within 30 s (up to three times).

On macOS, `ci/macos/run.sh` builds `PromptPro.app` and runs `tests/macos` with an empty home folder. It checks W-90 and W-91: starting the app registers the helper for Chrome, Chromium, Brave and Edge, and the extension, loaded in Playwright's Chromium, lists the app's library and saves into it (read back from the app's SQLite file). It drives the app's window and the Dock through macOS accessibility (System Events), for W-92, W-85, W-100, W-152 and W-153 (skipped on a Mac with one screen), and presses the inspector's Paste Clipboard and the clip queue's Add clipboard there for W-119 and W-118, so the terminal that runs it needs Accessibility permission (System Settings > Privacy & Security > Accessibility). It also runs the extension's side panel and in-page picker workflows W-103, W-104, W-105, W-106, W-108, W-109, W-110 and W-120 from the same test code as Linux (`tests/e2e-app/extensionFlows.mjs`), with the Mac clipboard. W-121 fetches a pinned, checksum-verified Ladybird release (a browser with its own engine, which has no extensions yet), opens a page through the WebDriver Ladybird ships, and inserts a prompt into it from the Command Deck. The app is started from the gate's terminal, whose Accessibility permission macOS extends to it, so the Deck's own Cmd+V runs; the check reads the page's text box back through WebDriver. W-52 stays a hand check for an installed copy, which needs its own Accessibility permission. W-122 fetches pinned Firefox and geckodriver builds (checked against Mozilla's SHA-256 sums), installs the extension as a temporary add-on, and points Firefox's helper-manifest lookup at the run's home folder, where the app registered its helper for Firefox. W-117 runs the picker, card and Save Selection flows in the installed Google Chrome when it is present (otherwise the test is reported as skipped): branded Chrome ignores `--load-extension`, so the gate loads the extension over the DevTools pipe (`--remote-debugging-pipe`, `Extensions.loadUnpacked`); the text that was on the clipboard is put back afterwards. W-125 to W-128 run the command line program inside the built bundle (`Contents/MacOS/promptpro-cli`) against the library of the running app, which it finds where the app keeps it, with no path given. It drives the real desktop, so use the Mac for nothing else while it runs. One run at a time: a second run started meanwhile prints `waiting for another macOS gate run` and starts when the first ends. A Dock menu choice that changes nothing in 6 s is made again, once, and printed as `retried: ...`; a failure to find something in the window reports what the accessibility tree held.

Both runs also check the Privacy page's two facts on the running app (`privacy.e2e.mjs`, `privacy.macos.mjs`): the database file and its folder are readable only by your account, and the app holds no connection to another machine. On Linux the test also counts the packets the container's network interfaces send while the app runs, and expects none.

## Inventory

| ID | Area | Workflow | Status | Evidence |
| :--- | :--- | :--- | :--- | :--- |
| W-01 | Prompts | Create a prompt and find it again after a restart | verified | tests/e2e-app/prompts.e2e.mjs |
| W-02 | Prompts | Edit a prompt and keep the change after a restart | verified | tests/e2e-app/prompts.e2e.mjs |
| W-03 | Prompts | Delete a prompt (Cancel keeps it) | verified | tests/e2e-app/prompts.e2e.mjs |
| W-04 | Prompts | Mark a prompt as a favourite and filter by Favorites | verified | tests/e2e-app/prompts.e2e.mjs |
| W-05 | Prompts | Search prompts by text | verified | tests/e2e-app/prompts.e2e.mjs |
| W-06 | Prompts | Put a prompt in a category and browse by category | verified | tests/e2e-app/prompts.e2e.mjs |
| W-07 | Prompts | Create a context and save a prompt in it | verified | tests/e2e-app/prompts.e2e.mjs |
| W-08 | Prompts | Preview a prompt with {{clipboard}} filled in | verified | tests/e2e-app/prompts.e2e.mjs |
| W-09 | Prompts | Copy the resolved prompt to the clipboard | verified | tests/e2e-app/prompts.e2e.mjs |
| W-10 | Prompts | See a prompt's version history and restore a checkpoint | verified | tests/e2e-app/prompts.e2e.mjs |
| W-11 | Prompts | Export prompts to a file and import them back | verified | tests/e2e-app/prompts.e2e.mjs |
| W-12 | Prompts | Open a prompt in an external editor | manual | Opens another application |
| W-20 | Capture | A copied text appears in the Inbox | verified | tests/e2e-app/capture.e2e.mjs |
| W-21 | Capture | Pause capture, copy text, and it does not appear | verified | tests/e2e-app/capture.e2e.mjs |
| W-98 | Capture | Text a password manager marks private is not captured | verified | tests/e2e-app/capture.e2e.mjs |
| W-99 | Capture | A new install asks before capturing, and nothing is captured until capture is turned on | verified | tests/e2e-app/capture.e2e.mjs |
| W-22 | Inbox | Delete an Inbox item and restore it from the bin | verified | tests/e2e-app/capture.e2e.mjs |
| W-23 | Inbox | Empty the Inbox bin | verified | tests/e2e-app/capture.e2e.mjs |
| W-24 | Inbox | Turn an Inbox item into a prompt | verified | tests/e2e-app/capture.e2e.mjs |
| W-25 | Capture | A copied image appears in the Inbox | verified | tests/e2e-app/capture.e2e.mjs |
| W-30 | Clip queue | Add clips and copy them out oldest first | verified | tests/e2e-app/queue.e2e.mjs |
| W-31 | Clip queue | Switch to newest first | verified | tests/e2e-app/queue.e2e.mjs |
| W-32 | Clip queue | Pin a clip and find it under Pinned after a restart | verified | tests/e2e-app/queue.e2e.mjs |
| W-33 | Clip queue | Remove a clip and restore it from the Recycle Bin | verified | tests/e2e-app/queue.e2e.mjs |
| W-34 | Clip queue | Write in the Scratchpad and keep it after a restart | verified | tests/e2e-app/queue.e2e.mjs |
| W-35 | Clip queue | Clean up a clip (trim, strip HTML, change case) | verified | tests/e2e-app/queue.e2e.mjs |
| W-36 | Clip queue | Export the queue as JSON or text and import it | verified | tests/e2e-app/queue.e2e.mjs |
| W-37 | Clip queue | Remove and batch-delete clips while a search filters the queue | verified | tests/e2e-app/queue.e2e.mjs |
| W-40 | Text inspector | Count characters, words and tokens of pasted text | verified | tests/e2e-app/inspector.e2e.mjs |
| W-41 | Text inspector | Transform text (sort, dedupe, JSON, URL encode) | verified | tests/e2e-app/inspector.e2e.mjs |
| W-42 | Text inspector | Warn when text looks like a secret | verified | tests/e2e-app/inspector.e2e.mjs |
| W-50 | Command Deck | Open the Deck from the launcher action (--deck) | verified | tests/e2e-app/deck.e2e.mjs |
| W-51 | Command Deck | Find a prompt in the Deck and copy it (Alt+Enter) | verified | tests/e2e-app/deck.e2e.mjs |
| W-52 | Command Deck | Insert a prompt into the app you were using | manual | PromptPro types with simulated keys, which macOS allows only after the user grants it Accessibility. A freshly built app has no grant, so this is checked by hand |
| W-53 | Command Deck | Open the Deck with its global shortcut | verified | tests/e2e-app/deck.e2e.mjs |
| W-54 | Command palette | Open the palette with Cmd/Ctrl+K and run an action | verified | tests/e2e-app/deck.e2e.mjs |
| W-60 | Settings | Switch context by app (add and remove a rule) | verified | tests/e2e-app/settings.e2e.mjs |
| W-61 | Settings | Turn sounds on and off | verified | tests/e2e-app/settings.e2e.mjs |
| W-62 | Settings | Set a hotkey for a prompt, and it works at once | verified | tests/e2e-app/settings.e2e.mjs |
| W-63 | Settings | See where data is stored and make a backup | verified | tests/e2e-app/settings.e2e.mjs |
| W-123 | Settings | Restore a backup by following the manual, with prompts kept as files | verified | tests/e2e-app/settings.e2e.mjs |
| W-64 | Settings | Choose a prompts folder | verified | tests/e2e-app/settings.e2e.mjs |
| W-70 | Libraries | Create a library and add a prompt to it | verified | tests/e2e-app/libraries.e2e.mjs |
| W-71 | Libraries | Remove a prompt from a library | verified | tests/e2e-app/libraries.e2e.mjs |
| W-75 | A/B testing | Create an experiment with two variants and log results | verified | tests/e2e-app/abtest.e2e.mjs |
| W-80 | App | Open PromptPro and see its window | verified | tests/e2e-app/prompts.e2e.mjs |
| W-81 | App | Open a blank prompt from the launcher action (--new-prompt) | verified | tests/e2e-app/deck.e2e.mjs |
| W-82 | App | Pause or resume capture from the launcher action (--toggle-capture) | verified | tests/e2e-app/capture.e2e.mjs |
| W-83 | App | Open PromptPro a second time and get the same window back | verified | tests/e2e-app/prompts.e2e.mjs |
| W-84 | App | Use the tray menu | manual | Tray icons need a real desktop session |
| W-85 | App | Use the macOS Dock menu | verified | tests/macos/window.macos.mjs |
| W-152 | App | On macOS, close the main window: PromptPro keeps running, a click on its Dock icon opens the window again, and the hotkey still opens the Deck | verified | tests/macos/window.macos.mjs |
| W-153 | Command Deck | With the main window on another screen, open the Deck and type at once (macOS) | verified | tests/macos/window.macos.mjs |
| W-100 | Command Deck | Drag the Deck, click another app and it goes away, and it reopens where it was left | verified | tests/macos/window.macos.mjs |
| W-86 | App | Use PromptPro at phone width | verified | tests/e2e-app/layout.e2e.mjs |
| W-90 | Extension | Share prompts between the Chrome extension and the app (each sees the other's) | verified | tests/e2e-app/extension.e2e.mjs |
| W-91 | Extension | Register the helper the Chrome extension uses when PromptPro starts | verified | tests/e2e-app/extension.e2e.mjs |
| W-92 | Extension | A prompt saved through the extension helper appears in the open app | verified | tests/e2e-app/extension.e2e.mjs |
| W-93 | Extension | Delete a prompt from the extension and it leaves the app | verified | tests/e2e-app/extension.e2e.mjs |
| W-94 | Extension | Mark a prompt as a favourite from the extension and the app lists it under Favorites | verified | tests/e2e-app/extension.e2e.mjs |
| W-95 | Extension | Fill a prompt from the extension: variables and an included prompt from the library | verified | tests/e2e-app/extension.e2e.mjs |
| W-96 | Extension | Insert a prompt from the extension into the text box last clicked on a web page | verified | tests/e2e-app/extension.e2e.mjs |
| W-97 | Extension | Save text selected on a web page as a prompt, as the right-click menu item does | verified | tests/e2e-app/extension.e2e.mjs |
| W-101 | Extension | The web page cannot read the in-page picker: prompts, the variables form or the clipboard, and a picker it adds itself lists nothing | verified | tests/e2e-app/extension.e2e.mjs |
| W-102 | Extension | Manage the library from the side panel: new, search, category, favourite, edit and delete | verified | tests/e2e-app/extension.e2e.mjs |
| W-103 | Extension | Copy and insert a prompt from its side panel card, filling its variables first | verified | tests/e2e-app/extension.e2e.mjs |
| W-104 | Extension | Use the side panel clip stream: starts empty, grab (never a secret), select, merge, JSON, clean, copy, insert, pop, delete and purge | verified | tests/e2e-app/extension.e2e.mjs |
| W-105 | Extension | Run a prompt from the side panel command bar, and switch views and sound | verified | tests/e2e-app/extension.e2e.mjs |
| W-151 | Extension | Choose light or dark once: the app and the side panel take it over from each other | verified | tests/e2e-app/extension.e2e.mjs |
| W-106 | Extension | Search the in-page picker and choose a prompt with the keyboard | verified | tests/e2e-app/extension.e2e.mjs |
| W-107 | Extension | Open the side panel (Cmd+Shift+P, Alt+Shift+P) and the in-page picker (Cmd+Shift+K, Alt+Shift+K) with the extension's keyboard commands | manual | These are browser commands: Chromium handles the keys itself, and the DevTools protocol cannot press them. The tests open the picker with the message the command sends (W-101, W-106). |
| W-108 | Extension | Use the extension without the desktop app: library, insert and grab work from its own storage | verified | tests/e2e-app/extension.e2e.mjs |
| W-154 | Extension | Without the desktop app, export every prompt kept in the browser to a file that PromptPro imports | verified | tests/e2e-app/extension.e2e.mjs |
| W-109 | Extension | Save Selection on a password manager, bank or sign-in site saves nothing and says why | verified | tests/e2e-app/extension.e2e.mjs |
| W-110 | Extension | Add and remove your own blocked sites in the side panel, and Save Selection follows the list | verified | tests/e2e-app/extension.e2e.mjs |
| W-111 | Command Deck | Use a prompt with blanks from the Deck: it asks for each one, then copies the filled prompt | verified | tests/e2e-app/deck.e2e.mjs |
| W-112 | Command Deck | Use a prompt with blanks from its hotkey: the Deck opens on its form, then inserts the filled prompt | verified | tests/e2e-app/deck.e2e.mjs |
| W-113 | Extension | A prompt with hidden characters asks before the picker inserts it, and Strip and insert drops them | verified | tests/e2e-app/extension.e2e.mjs |
| W-114 | Command Deck | A prompt with hidden characters asks before the Deck inserts it, and Strip and insert drops them | verified | tests/e2e-app/deck.e2e.mjs |
| W-115 | Prompts | The editor marks hidden characters in a prompt and Remove them drops them | verified | tests/e2e-app/prompts.e2e.mjs |
| W-116 | Extension | Always strip on a site inserts there without asking, and Remove in the side panel asks again | verified | tests/e2e-app/extension.e2e.mjs |
| W-117 | Extension | In installed Google Chrome on macOS, the extension reaches the app, inserts its prompts and saves a selection into it | verified | tests/macos/sidepanel.macos.mjs |
| W-118 | Clip queue | Add what is on the clipboard to the queue, never a secret | verified | tests/e2e-app/queue.e2e.mjs |
| W-119 | Text inspector | Paste the clipboard into the text inspector | verified | tests/e2e-app/inspector.e2e.mjs |
| W-120 | Extension | The open side panel shows prompts saved by Save Selection or the desktop app, without refresh | verified | tests/e2e-app/extension.e2e.mjs |
| W-121 | Command Deck | On macOS, insert a prompt from the Command Deck into a page in the Ladybird browser | verified | tests/macos/ladybird.macos.mjs |
| W-122 | Extension | In Firefox on macOS, the extension reaches the app, inserts its prompt with the picker and saves a selection into it | verified | tests/macos/firefox.macos.mjs |
| W-124 | Extension | Prompts saved, edited, starred and deleted while the app cannot be reached are in the library once it can | verified | tests/e2e-app/extension.e2e.mjs |
| W-125 | Command line | From a terminal, list the running app's library, found where the app keeps it | verified | tests/macos/cli.macos.mjs |
| W-126 | Command line | From a terminal, fill a prompt's blanks with values and piped text, and print the result | verified | tests/macos/cli.macos.mjs |
| W-127 | Command line | From a terminal, check text for secrets with the app's rules (exit 1 on a secret, never printed) | verified | tests/macos/cli.macos.mjs |
| W-128 | Command line | An MCP client lists and fills prompts through `promptpro-cli mcp` | verified | tests/macos/cli.macos.mjs |
| W-129 | Prompt editor | Every tooltip in the prompt editor appears on hover and on keyboard focus, with its text and inside the window | verified | tests/e2e-app/tooltips.e2e.mjs |
| W-130 | Settings | With Show tooltips on hover off, hovering shows no tooltip while keyboard focus still does | verified | tests/e2e-app/tooltips.e2e.mjs |
| W-131 | Prompts | Change a prompt without a checkpoint and restore the text it had | verified | tests/e2e-app/prompts.e2e.mjs |
| W-132 | Prompts | Restore a deleted prompt with its history, or delete it permanently | verified | tests/e2e-app/prompts.e2e.mjs |
| W-133 | Command line | From a terminal, add, edit, favourite and delete a prompt; the open app shows each change and can undo it | verified | tests/e2e-app/cli.e2e.mjs |
| W-134 | Command line | An agent given write access adds and edits a prompt; the open app shows it, keeps the text it replaced, and without that access refuses both | verified | tests/e2e-app/cli.e2e.mjs |
| W-135 | Command line | From a terminal, compare and restore an earlier version, and bring back a deleted prompt; the open app shows each | verified | tests/e2e-app/cli.e2e.mjs |
| W-136 | Command line | From a terminal, export the library to a file and import it again; the open app shows the prompt that comes back | verified | tests/e2e-app/cli.e2e.mjs |
| W-137 | Command line | Press Tab in a terminal to finish a command, a prompt name, a blank or one of its choices | verified | tests/e2e-app/cli.e2e.mjs |
| W-138 | Command line | Compare two prompts on a model in a terminal: pick answers without being told which prompt wrote them, and get a result | verified | tests/e2e-app/cli.e2e.mjs |
| W-139 | A/B testing | Pick the answers of a saved comparison without being told which prompt wrote them, across a restart, and get a result | verified | tests/e2e-app/abtest.e2e.mjs |
| W-140 | Extension | In Chromium's developer tools, find what is wrong on a page, record the steps that lead to it, copy a prompt about it, and check the page again after a change | verified | tests/e2e-app/devtools.e2e.mjs |
| W-141 | Extension | The same in the developer tools of Firefox and Google Chrome on macOS | verified | tests/macos/devtools.macos.mjs |
| W-142 | Clip queue | Use a prompt with two `[POPCLIP]`: it takes the next two clips, and only those leave the queue | verified | tests/e2e-app/queue.e2e.mjs |
| W-143 | Clip queue | Use a prompt that needs more clips than the queue has: it is refused with both numbers, and no clip is lost | verified | tests/e2e-app/queue.e2e.mjs |
| W-144 | Command line | From a terminal, fill each `[POPCLIP]` of a prompt with its own file | verified | tests/e2e-app/cli.e2e.mjs |
| W-145 | Clip queue | From any app, add what is on the clipboard with a hotkey: a notification says so, a secret is not added, and a prompt takes the clips | verified | tests/e2e-app/queue.e2e.mjs |
| W-146 | Clip queue | Change the clip queue hotkey, keep it after a restart, and switch it off | verified | tests/e2e-app/queue.e2e.mjs |
| W-147 | Clip queue | Close the main window while PromptPro runs: the queue is kept, and the hotkey still adds to it | verified | tests/e2e-app/queue.e2e.mjs |
| W-150 | Clip queue | Use a prompt that names clips by number: 1 is the clip pasted next, the clips stay in the queue, and a number the queue does not have is refused | verified | tests/e2e-app/queue.e2e.mjs |
| W-148 | App | In Terminal, iTerm2 or another Mac app, save selected text with **PromptPro: Save Selection as Prompt** in the Services menu: it is saved under Saved and the open list shows it; a secret or an empty selection is not saved | verified | tests/macos/services.macos.mjs |
| W-149 | App | In Terminator on Linux, save selected text with **PromptPro: Save Selection as Prompt** in the terminal's right-click menu: PromptPro installs the plugin, the text is saved under Saved, a secret is not saved, and the item is missing when nothing is selected | verified | tests/e2e-app/terminator.e2e.mjs |
| W-157 | Command line | While the app is open, a prompt added, moved, edited or deleted from a terminal shows without a click, and unsaved text is kept | verified | tests/e2e-app/cli.e2e.mjs |
| W-158 | Command line | While the app is open, several commands change one prompt at the same moment: one takes it, every added line is kept, and the app shows the result | verified | tests/e2e-app/cli.e2e.mjs |
| W-159 | Command line | While the app is open, create and rename a context, a library and a category from a terminal and put a prompt in them: the app shows each without a click | verified | tests/e2e-app/cli.e2e.mjs |
| W-160 | Command line | From a terminal, wait for the next prompt in a category and take it: a prompt saved in the open app ends the wait, and the app shows it moved | verified | tests/e2e-app/cli.e2e.mjs |
| W-161 | Command line | From a terminal, pin a clip, keep a version with a note, save an Inbox item and back up; the open app shows all four | verified | tests/e2e-app/cli.e2e.mjs |

W-64: the real-app test sets the folder through the same command the folder dialog calls. Picking the folder in GTK's Select Folder dialog is checked by hand, because that dialog takes no input under Xvfb.

W-148: the test hands the selection to the Service with `NSPerformService`, the call the Services menu makes, so macOS routes it to the running app. Choosing the item in Terminal's or iTerm2's menu is checked by hand, and the notification it shows is not read by the test.

W-149: the test loads the plugin with Terminator's own plugin code, selects text in a real Terminator terminal, builds the right-click menu's items as Terminator does and chooses the item. Opening the menu with the mouse is checked by hand. The notification's text is read from the plugin, because no notification service runs in the test.

W-140 and W-141: a small driver clicks the tab's buttons from inside the extension's DevTools page, because browsers offer no way to open an extension's tab from outside; W-140 also opens the real tab through Chromium's own DevTools code. The test pages and the rules were written together, so real sites can be harder. The test copy of the extension cannot reach the app. Saving from the tab into the app's library, with the open side panel showing the prompt, is checked in Chromium on Linux (`tests/e2e-app/extension.e2e.mjs`).

W-93 to W-97: the tests send the side panel's own messages to the extension's background worker in Playwright's Chromium, against the real app and helper. W-96 inserts into a local web page's text box. W-97, W-109 and W-110 run the function the right-click menu item runs, with the selection and page address Chromium would pass (W-109 gives a bank's address, so no bank site is visited); opening Chromium's context menu and choosing the item is checked by hand, because a browser's own menus cannot be opened or clicked over the DevTools protocol.

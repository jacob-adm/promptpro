# Open PromptPro

- Start PromptPro from your applications menu. The main window opens on the Prompts page (W-80).
- Start it a second time and you get the same window back, not a second copy (W-83).
- On Linux, right-click the PromptPro launcher for three shortcuts. You can also pass the same flags on the command line:
  - `--deck` opens the Command Deck (W-50).
  - `--new-prompt` opens a blank prompt (W-81).
  - `--toggle-capture` pauses or resumes clipboard capture (W-82).
- On macOS, right-click PromptPro in the Dock for the same three: New Prompt, Command Deck, and Pause (or Resume) Clipboard Capture (W-85).
- On macOS, PromptPro keeps running when you close its window, so the hotkeys, capture and the menu bar icon go on working. Click its Dock icon to open the window again, and press **Cmd+Q** to quit (W-152).
- On macOS, select text in Terminal, iTerm2 or another app, right-click it and choose **Services > PromptPro: Save Selection as Prompt**. The text is saved into your library under the category Saved, as the browser extension's [Save Selection](browser-extension.md#save-selection-and-blocked-sites) does, and a notification says so. Text that looks like a secret, such as a key or password, is not saved, and the notification says why (W-148). If the item is missing, turn it on in System Settings > Keyboard > Keyboard Shortcuts > Services > Text.
- On Linux, in Terminator, select text, right-click it and choose **PromptPro: Save Selection as Prompt**. The text is saved into your library under the category Saved, as the browser extension's [Save Selection](browser-extension.md#save-selection-and-blocked-sites) does, and a notification says so. Text that looks like a secret, such as a key or password, is not saved, and the notification says why. The item shows only when text is selected (W-149). PromptPro installs the plugin when it starts, if Terminator is installed; turn it on once in Terminator under **Preferences > Plugins > PromptProSaveSelection**. The plugin runs `promptpro-cli`, which the package installs; with the AppImage, link `promptpro-cli` into a folder on your `PATH` (see [Command line](command-line.md)).
- The bar at the top of the window opens **Prompts**, **Inbox**, **Clip queue** and **Settings**. **More** holds **Text inspector**, **Libraries**, **A/B testing** and **Privacy**, which says what PromptPro stores and checks pasted text for secrets. The button at the right end of the bar switches between light and dark, in the [browser extension](browser-extension.md#side-panel) too.
- The tray icon (in the menu bar on macOS) has a menu with **Open PromptPro**, **Command Deck…**, **Recent clips**, **Favorite prompts**, **Copy last used prompt**, pause or resume capture, and **Quit PromptPro**. Choosing a recent clip or a favourite inserts it into the app you are in.
- The window works at phone width, where the **Menu** button opens the list of pages (W-86).

---

[← Install](install.md) · [Manual home](README.md) · [Prompts →](prompts.md)

# Command Deck and command palette

![The Command Deck asking for the blanks of a prompt before it inserts it](../images/deck-fill.png)

- Press **Cmd+Shift+Space** (macOS) or **Ctrl+Shift+Space** (Linux) in any app to open the Command Deck (W-53).
- Type to find a prompt, move with the arrow keys, and press **Enter** to insert it into the app you were in. Matching Inbox clips are listed after the prompts.
- Press **Alt+Enter** to copy the prompt instead of inserting it (W-51).
- **Enter** pastes the text, unless a rule for that app says otherwise (see [Settings](settings.md)). **Shift+Enter** types it out instead, or pastes it if the rule says to type. **Cmd+1** to **Cmd+9** (**Ctrl** on Linux) insert one of the first nine entries.
- A prompt with blanks, such as `{{topic}}`, `[PROMPT="Audience"]` or a choice list (`{{length:short|long}}` or `[PROMPTOPTIONS="Tone" OPTIONS="Short|Long"]`), asks for each one in the Deck before anything is inserted. Defaults (`{{tone=formal}}`, `DEFAULT="..."`) are filled in already, a choice list starts on its first option, and any other blank with no default must be filled. The form shows the text it will insert; press **Enter** to use it or **Escape** to go back (W-111).
- A per-prompt hotkey or a tray menu favourite asks too: when the prompt has a blank with no default, the Command Deck opens on its form, and inserts into the app you were in once you fill it (W-112). A prompt whose blanks all have defaults is inserted at once.
- A prompt that reads or writes files (`{{file:...}}`, `[CLIPBOARDFROMFILE]`, `[TOTEXTFILE]`), presses Enter by itself (`[AUTOSUBMIT]`) or types its text key by key (`[MIMIC]`, where a line break presses Enter) asks once in the Command Deck before it runs. The Deck lists the files and shows what it will insert; **Allow and use** runs it, and you are asked again if the prompt changes, or if a prompt it includes changes. `[TOTEXTFILE]` writes only to a full path (`~/` counts). A path in the home or temp folder is written once the prompt is allowed. A hidden file or folder (such as `~/.zshrc`), a login-startup folder, or any place outside the home folder has its own box in the Deck, and is written only after you tick that exact path. Previews never read or write files. Until a prompt is allowed, a hotkey or the tray will not run it, and the browser extension will not insert it.
- Text from outside the prompt goes in exactly as it is: a file, a clip, the clipboard, the selected text, a page's title and address, and what you type or paste into a blank. A code inside it, such as `{{clipboard}}` or `[TOTEXTFILE]`, stays text and does nothing. The browser extension does the same when the app is not running. Codes in the prompt itself, in a prompt it includes and in a blank's default still work.
- Drag the strip across the top of the Command Deck to move it; it opens there again next time, unless that screen is gone. Clicking into another app or window puts the Deck away, as **Escape** does (W-100).
- On a Mac with more than one screen, the Deck takes the keyboard when it opens, also when the main window is on another screen (W-153).
- In the main window, press **Cmd+K** (macOS) or **Ctrl+K** (Linux) to open the command palette. Type a command and press **Enter** to run it (W-54).
- The Command Deck inserts into any app, including browsers without the extension. On macOS this is checked with Ladybird, a browser with its own engine (W-121). PromptPro inserts by pressing Cmd+V for you, which macOS allows only after you add PromptPro under System Settings › Privacy & Security › Accessibility. Until then the Deck comes back and says so, and the prompt is on the clipboard for you to paste. If it still says so after an update with the switch on, see [Install](install.md#macos).

---

[← Text inspector](text-inspector.md) · [Manual home](README.md) · [Codes and filters →](codes.md)

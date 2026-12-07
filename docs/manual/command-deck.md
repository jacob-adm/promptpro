# Command Deck and command palette

- Press **Cmd+Shift+Space** (macOS) or **Ctrl+Shift+Space** (Linux) in any app to open the Command Deck (W-53).
- In the Command Deck, type to find a prompt and press **Alt+Enter** to copy it (W-51).
- A prompt with blanks, such as `{{topic}}`, `[PROMPT="Audience"]` or a choice list `[PROMPTOPTIONS="Tone" OPTIONS="Short|Long"]`, asks for each one in the Deck before anything is inserted. Defaults (`{{tone=formal}}`, `DEFAULT="..."`) are filled in already, a choice list starts on its first option, and a blank with no default must be filled. The form shows the text it will insert; press **Enter** to use it or **Escape** to go back (W-111).
- A per-prompt hotkey or a tray menu favourite asks too: when the prompt has a blank with no default, the Command Deck opens on its form, and inserts into the app you were in once you fill it (W-112). A prompt whose blanks all have defaults is inserted at once.
- A prompt that reads or writes files (`{{file:...}}`, `[CLIPBOARDFROMFILE]`, `[TOTEXTFILE]`) or presses Enter by itself (`[AUTOSUBMIT]`) asks once in the Command Deck before it runs. The Deck lists the files and shows what it will insert; **Allow and use** runs it, and you are asked again if the prompt changes, or if a prompt it includes changes what it reads, writes or sends. `[TOTEXTFILE]` writes only to a full path (`~/` counts). A path in the home or temp folder is written once the prompt is allowed. A hidden file or folder (such as `~/.zshrc`), a login-startup folder, or any place outside the home folder has its own box in the Deck, and is written only after you tick that exact path. Previews never read or write files. Until a prompt is allowed, a hotkey or the tray will not run it, and the browser extension will not insert it.
- Drag the strip across the top of the Command Deck to move it; it opens there again next time, unless that screen is gone. Clicking into another app or window puts the Deck away, as **Escape** does (W-100).
- In the main window, press **Cmd+K** (macOS) or **Ctrl+K** (Linux) to open the command palette. Type a command and press **Enter** to run it (W-54).
- The Command Deck inserts into any app, including browsers without the extension. On macOS this is checked with Ladybird, a browser with its own engine (W-121). PromptPro inserts by pressing Cmd+V for you, which macOS allows only after you add PromptPro under System Settings › Privacy & Security › Accessibility. Until then the Deck comes back and says so, and the prompt is on the clipboard for you to paste.

---

[← Text inspector](text-inspector.md) · [Manual home](README.md) · [Browser extension →](browser-extension.md)

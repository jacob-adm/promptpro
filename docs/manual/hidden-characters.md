# Hidden characters

- Before the picker, the side panel or the Command Deck inserts text that holds hidden characters (zero-width spaces, direction controls, Unicode tag characters), it shows the text with each one marked as `⟦U+…⟧`. Choose **Strip and insert**, **Insert as is** or **Cancel**. W-113 checks this in the picker and W-114 in the Deck. A hotkey, the tray and a card's **Copy** have no window to ask in, so they insert nothing and tell you to use the prompt from the Deck.
- The prompt editor marks hidden characters the same way under the text box and offers **Remove them** (W-115). An import or a synced prompt folder keeps the text but names the prompts that carry hidden characters.
- To stop being asked in one place, choose where hidden characters are always stripped. In the extension's dialog, tick **Always strip them on <site>**; the side panel's Blocked sites dialog lists those sites, and **Remove** brings the question back (W-116). In the app, tick a source under **Settings → Hidden characters**: the Command Deck, a prompt's own hotkey, the tray menu or a card's **Copy**. The Deck's dialog has the same box for the Deck. A hotkey, the tray or Copy set this way inserts the text without its hidden characters instead of refusing.

---

[← Browser extension](browser-extension.md) · [Manual home](README.md) · [Settings →](settings.md)

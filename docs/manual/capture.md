# Capture and the Inbox

![The Inbox with text and pictures that were copied](../images/inbox.png)

- The first time PromptPro starts, it asks whether to keep what you copy, says what it skips and where it stores it, and offers to keep pictures too. Nothing is captured until you choose **Turn on capture**; **Not now** leaves capture off, and you can turn it on later from the Inbox (W-99).
- Text you copy in any application appears in the **Inbox** (W-20). Copied images appear there too, if you chose to keep pictures (W-25).
- Click **Pause capture** to stop collecting. While the Inbox says **Capture paused**, nothing you copy is saved; click **Resume capture** to start again (W-21). You can also pause and resume from the menu bar or tray menu, the macOS Dock menu and the command line; the Inbox shows the change (W-82).
- Text that looks like an API key, private key, token, card number or social security number is not saved.
- Nothing is saved while an app on the ignored list is in front. The list starts with common password managers. To change it, open **Privacy filters** at the bottom of the Inbox, edit **Ignored apps** (one per line) and click **Save filters**. The switch for keeping pictures is there too.
- Anything a password manager marks as private on the clipboard is never saved, whichever app it comes from. This uses the concealed and transient markers on macOS and the KDE password-manager marker that KeePassXC sets on Linux; on Linux it needs `xclip` (X11) or `wl-paste` (Wayland) installed (W-98).
- **Delete** moves an item to **Trash**. Open **Trash** and click **Restore** to bring it back (W-22). **Empty trash** removes everything in the trash for good (W-23).
- The Inbox keeps the newest 500 items and moves older ones to the trash. The trash keeps the newest 200 and deletes the rest for good. Save an item as a prompt to keep it.
- Type in **Filter by text or app…** to narrow the list.
- **Save as prompt** turns an Inbox item into a prompt on the Prompts page (W-24).

---

[← Export and import](export-and-import.md) · [Manual home](README.md) · [Clip queue →](clip-queue.md)

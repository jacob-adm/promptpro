# Clip queue

The **Clip queue** page holds clips that you copy back out one at a time.

**The active queue is not saved.** Clips still in it are gone when you quit PromptPro. To keep one, pin it; to keep them all, export the queue first. Pinned clips, the Recycle Bin and the Scratchpad are kept.

1. Type or paste text and click **Add to queue**, or click **Add clipboard** to add what is on the clipboard. Add clipboard never adds text that looks like a secret (W-118).
2. Click **Copy next clip** to put the next clip on the clipboard. The queue starts **Oldest first** (W-30); switch to **Newest first** to reverse it (W-31).
3. **Pin clip** keeps a clip under **Pinned**, and it stays there after a restart (W-32). A pinned clip is also a favourite prompt in the category Pinned.
4. Removed clips go to the **Recycle Bin**, where you can restore them to the **Active Queue** (W-33).
5. The **Scratchpad** tab is a notepad that keeps its text after a restart (W-34).
6. Each clip has clean-up buttons. For example, **Remove HTML and XML tags**, **Capitalize each word** and **Invert lowercase / uppercase letters** change the clip in place (W-35).
7. **Export JSON** and **Export TXT** save the queue to a file. **Import clips** takes pasted JSON or text, and **Import Clips** adds it to the queue (W-36).
8. **Search clips** filters the queue. While it does, a clip's buttons act on that clip, and **Select All** selects only the clips shown, so **Delete All** never removes a hidden clip. Changing the search clears the selection (W-37).

## Use clips in a prompt

Write `[POPCLIP]` or `{{popclip}}` in a prompt wherever a clip should go, for example `Compare [POPCLIP] with [POPCLIP]`. When you use the prompt from the Command Deck, a hotkey, the menu bar menu or a prompt's Copy button, each one takes the next clip, oldest or newest first as the page is set. Those clips leave the queue once the text is inserted or copied (W-142). A clip goes in as it is: codes inside it, such as `[DATE]`, are not filled in. `[CLIPBOARD]` in the same prompt is still what is on the clipboard.

If the queue has too few clips, the prompt is not used. The message says how many clips the prompt takes and how many there are, and no clip is lost (W-143).

The command line program does not see the app's queue; give it clips [as files](command-line.md#fill-a-prompt). The browser extension does not take clips from the app's queue either.

---

[← Capture and the Inbox](capture.md) · [Manual home](README.md) · [Text inspector →](text-inspector.md)

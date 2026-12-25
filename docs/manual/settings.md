# Settings

![The top of the Settings page](images/settings.png)

- **Switch by app**: enter an app name, choose a context and an insert method, and click **Add rule**. The rule is kept after a restart, and its remove button deletes it (W-60).
- **Sounds**: the **Play a short sound** switch turns sounds on and off (W-61).
- **Tooltips**: **Show tooltips on hover** turns off the tooltips that appear when the pointer rests on a control. Tooltips on keyboard focus and the **?** help buttons stay on (W-130).
- **Hotkeys** are set in the prompt editor, not in Settings: on the Prompts page, open a prompt, click its hotkey field, then press a combination such as Ctrl+Alt+J. It works at once, in any app. **Clear** removes the hotkey (W-62). One more hotkey, under **Shortcuts** in Settings, [adds the clipboard to the clip queue](clip-queue.md#add-clips-with-a-hotkey) (W-146).
- **Your data**: Settings shows where your data is stored. **Back up now** adds a backup to the **Backups** list (W-63). PromptPro also makes a backup once a day while it runs. It keeps the newest 14 backups, counting both kinds, and deletes older ones. Each backup is a copy of the whole database. To use one, see [Restore a backup](#restore-a-backup).
- **Prompts as files**: click **Choose folder…** to keep prompts in a folder you pick, and **Turn off** to stop using it (W-64). Every prompt becomes a Markdown file there, and an edit on either side reaches the other within seconds.

  **Deleting works both ways.** Delete a file and PromptPro deletes its prompt; delete a prompt and its file goes too. This includes files that a synced drive or git removes. PromptPro refuses a sync that would delete more than three prompts and more than half of your library; smaller deletions go through. A prompt deleted this way can be [restored](prompts.md#restore-a-deleted-prompt) for 30 days. Click **Turn off** before you move or clear the folder.

## Restore a backup

Restoring replaces everything in PromptPro with what it held when the backup was made: prompts, version history, libraries, the Inbox and settings. Anything added since is only in the database you set aside in step 3 (W-123).

1. In **Settings**, under **Your data**, click **Show data folder**.
2. Quit PromptPro with **Quit PromptPro** in the tray menu (the menu bar on macOS). Closing the window is not enough. Quit any browser that uses the PromptPro extension too, because the extension opens the same database.
3. In the data folder, rename `promptpro.db` to `promptpro-before-restore.db`. If there is a `promptpro.db-journal`, PromptPro did not quit cleanly: start it, quit it again and check that the file is gone before you rename anything.
4. Open the `backups` folder and copy the backup you want into the data folder. The names hold the date, and the time for a backup you made yourself. Copy it, do not move it.
5. Rename the copy to `promptpro.db` and start PromptPro.

To undo the restore, quit PromptPro again, delete `promptpro.db` and rename `promptpro-before-restore.db` back to `promptpro.db`.

- **Prompts as files** is off after a restore. Choose the folder again to turn it on: prompts missing from the folder are written to it, prompts found only in the folder are added to PromptPro, and where both differ the newer edit is kept. To keep only what the backup holds, choose an empty folder.
- **Backups made by 1.1.3 or earlier** while Prompts as files was on still have it on. Restored, they lose again every prompt whose file has been deleted since. Do not restore one of these this way.
- Pictures in the Inbox are not part of a backup. A picture deleted since then does not come back. Pictures added since then can be deleted once the restored copy runs, so undoing the restore may not bring them back. To keep them, copy the `inbox-images` folder somewhere else first.

---

[← Hidden characters](hidden-characters.md) · [Manual home](README.md) · [Libraries and A/B testing →](libraries-and-ab-testing.md)

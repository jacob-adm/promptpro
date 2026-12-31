# Prompts

## Create, edit and delete

![The Prompts page with a list of prompts and the editor](../images/library.png)

1. On the Prompts page, click **New**.
2. Type the prompt and click **Create Prompt**. It is saved and is still there after a restart (W-01).
3. To change a prompt, click it, edit the text and click **Update Prompt** (W-02). **Cmd+S** (macOS) or **Ctrl+S** (Linux) in the text saves too, and so does **Cmd+Enter** or **Ctrl+Enter**.
   In the editor, rest the pointer on a control or move to it with Tab to see what it does. The token buttons, each with its own tooltip, are in the **Insert a variable or code** list (W-129); [Codes and filters](codes.md) explains them all.
4. To delete a prompt, click its **Delete prompt** button and confirm. Cancel keeps the prompt (W-03).

## Restore a deleted prompt

Prompts you delete are kept for 30 days in **Recently deleted**, under the prompt list. It appears once there is something in it. Click **Restore** to put a prompt back with its category, favorite mark, version history, libraries and hotkey (W-132). This also works for prompts deleted in the browser extension or by removing a synced file. If the prompt you delete is open in the editor, the editor is emptied; changes you had not saved come back when you restore the prompt and open it.

- If the prompt's context was deleted, it comes back in **Default Context**. If another prompt uses its hotkey now, it comes back without one.
- **Delete permanently** removes one prompt for good, and **Empty** removes all of them. Backups made earlier still hold them.
- Clips you unpin in the clip queue are not kept.

## Find prompts

- Click a prompt's **Mark as favorite** button, then click **Favorites** to list only your favourites (W-04).
- Type in **Search prompts** to filter the list by text (W-05).
- Give a prompt a category such as `Writing/Email`. The category then appears in the list, and clicking it shows its prompts (W-06).
- To add or rename categories, click the button beside the category list with the tooltip **Add, rename or remove categories**. Renaming a category updates every prompt in it.
- A prompt card also has a button to move the prompt to another category.

## Contexts

Open **Contexts**, type a name under **New workspace context...** and click **Add**. Prompts you create while that context is active are saved in it (W-07).

To rename a context, click its pencil button or double-click its name, type the new name and press Enter (Escape keeps the old one). To delete it, click its trash button and confirm; its prompts and any **Switch by app** rules that used it move to **Default Context**, so nothing is lost. **Default Context** cannot be renamed or deleted, and two contexts cannot share a name, whatever the case.

## Clipboard placeholders

- Write `{{clipboard}}` in a prompt and click **Live Preview** to see it filled with what is on your clipboard (W-08).
- Click **Copy result** to copy the filled-in prompt (W-09).
- The preview and **Copy result** use the same engine that inserts the prompt, so they give the text that will be inserted. A value typed in **Test [CLIPBOARD]** or **Test [SELECTION]** replaces the real one in the preview only, and the preview then says it uses a test value. Files named by `{{file:...}}` are shown by name, not read.
- On a prompt card, **Copy, filled in** copies the prompt filled in as the Command Deck would, except that it does not ask for blanks: a blank with no default is copied as written; **Copy raw template** (`{ }`) copies it as written.

## Version history

When a prompt's text is changed, PromptPro keeps the text it replaces as a version marked **Saved automatically** (W-131). This covers changes made in the app, in the browser extension, in a synced file and by an import. PromptPro keeps 50 automatic versions of each prompt. When there are more, it drops the text that was in use for the shortest time, and never the first one or the newest 10, so many edits made in a row by a program do not push out your own texts.

Click **Checkpoint Version** to save a version yourself, with an optional note. Checkpoints are never dropped. Open **History** to see the saved versions and click **Restore** to put one back in the editor. Click **Update Prompt** to keep the restored version (W-10).

Text you remove from a prompt therefore stays in its history. Deleting the prompt permanently deletes its history too.

---

[← Open PromptPro](open.md) · [Manual home](README.md) · [Export and import →](export-and-import.md)

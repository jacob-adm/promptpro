# Prompts

## Create, edit and delete

1. On the Prompts page, click **New**.
2. Type the prompt and click **Create Prompt**. It is saved and is still there after a restart (W-01).
3. To change a prompt, click it, edit the text and click **Update Prompt** (W-02).
   In the editor, rest the pointer on a control or move to it with Tab to see what it does. The token buttons, each with its own tooltip, are in the **Insert a variable or code** list (W-129).
4. To delete a prompt, click its **Delete prompt** button and confirm. Cancel keeps the prompt (W-03).

## Find prompts

- Click a prompt's **Mark as favorite** button, then click **Favorites** to list only your favourites (W-04).
- Type in **Search prompts** to filter the list by text (W-05).
- Give a prompt a category such as `Writing/Email`. The category then appears in the list, and clicking it shows its prompts (W-06).

## Contexts

Open **Contexts**, type a name under **New workspace context...** and click **Add**. Prompts you create while that context is active are saved in it (W-07).

To rename a context, click its pencil button or double-click its name, type the new name and press Enter (Escape keeps the old one). To delete it, click its trash button and confirm; its prompts and any **Switch by app** rules that used it move to **Default Context**, so nothing is lost. **Default Context** cannot be renamed or deleted, and two contexts cannot share a name, whatever the case.

## Clipboard placeholders

- Write `{{clipboard}}` in a prompt and click **Live Preview** to see it filled with what is on your clipboard (W-08).
- Click **Copy Resolved** to copy the filled-in prompt (W-09).
- The preview and **Copy Resolved** use the same engine that inserts the prompt, so they give the text that will be inserted. A value typed in **Test [CLIPBOARD]** or **Test [SELECTION]** replaces the real one in the preview only, and the preview then says it uses a test value. Files named by `{{file:...}}` are shown by name, not read.
- On a prompt card, **Copy, filled in** copies the prompt filled in as the Command Deck would, except that it does not ask for blanks: a blank with no default is copied as written; **Copy raw template** (`{ }`) copies it as written.

## Version history

Click **Checkpoint Version** to save a version, with an optional note. Open **History** to see the saved versions and click **Restore** to put one back in the editor. Click **Update Prompt** to keep the restored version (W-10).

---

[← Open PromptPro](open.md) · [Manual home](README.md) · [Export and import →](export-and-import.md)

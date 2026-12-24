# PromptPro on an iPhone

A small app that finds a prompt, fills its blanks, and copies or shares the result. It needs iOS 17 or later and the desktop app, which is where prompts are written and changed.

It is not in the App Store yet. To use it now, build it from the `mobile` folder with Xcode.

## Set it up

1. On your computer, open Settings, find **Prompts as files**, click **Choose folder…** and pick a folder in iCloud Drive or another synced drive. This puts a copy of your prompts in that drive.
2. On the iPhone, open PromptPro, tap **Choose folder** and pick the same folder. You do this once.

To look around first, tap **Try sample prompts**. The three samples are not kept, and choosing a folder replaces them.

## Use it

- **Find a prompt**: favorites come first. The search finds prompts that hold every word you type, in the text or the category. Pull down to read the folder again.
- **Fill it in**: each blank has its own field, and a choice list is a menu. **What gets copied** shows the exact text as you type. **Copy** and **Share** work once every blank without a default is filled.
- **Clipboard text**: a prompt that uses the clipboard or a selection has a field for that text. Tap **Paste** to fill it. The app never reads the clipboard by itself.
- **Secrets**: the app names what looks like a secret in the text, with the desktop app's rules. It does not stop you.

Blanks are filled by the same code as on the desktop, so the same values give the same text.

## What it does not do

- It never changes, moves or deletes a file. The Files app can: deleting a file there [deletes the prompt on your computer](settings.md) too.
- It does not add or edit prompts.
- It does not read or write the files a prompt names with `{{file:...}}`; it lists them instead.
- It reads the `.md` files in the folder itself, not those in subfolders.
- It makes no network requests and has no account. The synced drive moves the files.

---

[← Browser extension](browser-extension.md) · [Manual home](README.md) · [Command line →](command-line.md)

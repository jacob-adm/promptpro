# Text inspector

![The Text inspector warning about an AWS access key](../images/inspector.png)

Count, clean up and check a piece of text. Paste text into the **Text inspector** page, or click **Paste Clipboard** to put what is on the clipboard there (W-119):

- It counts characters, non-space characters, words, lines and estimated LLM tokens (W-40).
- **Dedup Lines**, **Sort Lines (A-Z)**, **Sort Lines (Z-A)**, **Prettify JSON**, **Minify JSON**, **URL Encode** and **URL Decode** transform the text in place (W-41).
- **Clean Spaces** removes extra spaces and blank lines, **Strip HTML** removes tags and keeps the line breaks, **Capitalize Words** puts a capital on each word, and **Swap / Inverse Case** swaps capitals and small letters.
- The page names the kind of text it sees, such as valid or malformed JSON, HTML, Markdown, SQL or a web address.
- The undo button takes back the last change. The other buttons copy the text or add it to the [clip queue](clip-queue.md).
- If the text looks like a secret, such as an AWS access key, a warning names the kind of secret (W-42).

The token count is an estimate: one token for every four characters.

The prompt editor has the same tools for the prompt you are writing, and three more: **Table to Markdown** turns HTML tables into Markdown, and **Extract URLs** and **Extract Emails** keep only the links or the addresses, one on each line. To do this each time a prompt is used, put a [filter](codes.md#filters) in the prompt instead.

---

[← Clip queue](clip-queue.md) · [Manual home](README.md) · [Command Deck and command palette →](command-deck.md)

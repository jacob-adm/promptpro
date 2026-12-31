# Codes and filters

A prompt can hold codes that PromptPro replaces when you use it. This page lists the ones that work everywhere: in the Command Deck, from a hotkey or the tray menu, with a prompt's Copy button and on the [command line](command-line.md). The prompt editor's **Insert a variable or code** list types most of them for you, and **Live Preview** shows the result.

![Live Preview with a blank filled in and the text that will be pasted](images/live-preview.png)

Every row with a result on this page is checked: a test fills the example with the engine the app uses, and fails if the result differs. In the examples `⏎` is a line break and `␣` is a space.

## Text and blanks

In these examples the clipboard holds `Ada`, the selected text is `Lovelace` and `topic` was filled in with `tests`.

| Code | What it gives | Example | Result |
| --- | --- | --- | --- |
| `{{clipboard}}` or `[CLIPBOARD]` | The text on the clipboard. | `Hi {{clipboard}}` | `Hi Ada` |
| `{{selection}}` or `[SELECTION]` | The text selected in the browser, when the extension inserts the prompt. Empty in the Command Deck. | `Hi [SELECTION]` | `Hi Lovelace` |
| `{{topic}}` | A blank: PromptPro asks for it. Any name will do. | `About {{topic}}` | `About tests` |
| `{{tone=formal}}` | A blank with a default. | `Be {{tone=formal}}` | `Be formal` |
| `{{size:short\|long}}` | A choice list, which starts on the first choice. | | |
| `[PROMPT="Audience" DEFAULT="everyone"]` | A blank with a longer label. | `For [PROMPT="Audience" DEFAULT="everyone"]` | `For everyone` |
| `{{include:name}}` | Another prompt, found by its ID, its category or the start of its text. If no prompt fits, or more than one does, PromptPro says so and inserts nothing. | | |
| `[RANDOM:1:6]` | A random whole number, both ends included. | `[RANDOM:3:3]` | `3` |
| `[GUID]` | A new random ID. | | |

`[URL]`, `[PAGETITLE]` and `[DOMAIN]` give the page you are on, when the [browser extension](browser-extension.md) inserts the prompt. The app cannot see your browser, so there they are empty.

## Dates

| Code | What it gives |
| --- | --- |
| `[DATE]`, `[TIME]`, `[DATETIME]` | The date, the time, or both. |
| `[DATE="DD/MM/YYYY"]` | The date in the format you write. |
| `{{date \| format:YYYY-MM-DD}}` | The same, as a filter. |

A format that does not exist is left as you wrote it.

## Clips

These use the [clip queue](clip-queue.md). In the examples the clipboard holds `Ada` and the queue holds `one` and `two`, with `one` pasted next.

A number counts in the order clips are pasted: 1 is the next clip, 2 the one after. **0 is the clipboard.** The Clip queue page shows the number on each clip.

| Code | What it does | Example | Result |
| --- | --- | --- | --- |
| `[POPCLIP]` or `{{popclip}}` | Inserts the next clip and takes it off the queue. | `[POPCLIP], [POPCLIP]` | `one, two` |
| `{{clip:2}}` or `[CLIPBOARD(2)]` | Inserts a clip by number and leaves it in the queue. | `{{clip:2}}, [CLIPBOARD(1)]` | `two, one` |
| `[POPFIRST]` | Takes the next clip off the queue and uses it as the clipboard in this prompt. | `[POPFIRST]{{clipboard}}` | `one` |
| `[POPLAST]` | The same with the last clip. | `[POPLAST]{{clipboard}}` | `two` |
| `[TOCLIPBOARD=2]` | Uses a clip as the clipboard in this prompt, and leaves it in the queue. | `[TOCLIPBOARD=2]{{clipboard}}` | `two` |
| `[MOVECLIP=2 TO=1]` | Moves a clip, for this prompt only. | `[MOVECLIP=2 TO=1][POPCLIP]` | `two` |
| `[DELETECLIP=1]` | Skips a clip, for this prompt only. | `[DELETECLIP=1][POPCLIP]` | `two` |
| `[NEWCLIP="text"]` | Puts a text before the first clip, for this prompt only. | `[NEWCLIP="new"][POPCLIP]` | `new` |
| `[PUSHCLIPBOARD]` | Puts the clipboard before the first clip, for this prompt only. | `[PUSHCLIPBOARD][POPCLIP]` | `Ada` |
| `[PINNEDITEM=0]` | Inserts a pinned clip. The **Pinned** tab shows each clip's code; the newest is 0. A number with no pinned clip gives nothing. | | |

The codes that take, move or skip clips work first, wherever they stand in the prompt. They change nothing in the queue except that a clip they take leaves it. If the queue does not have the clip a prompt inserts, the prompt is not used and a message says so. A clip inserted by number stays in the queue (W-150).

## Change the clipboard first

These change the clipboard text for this prompt only. Put them anywhere in the prompt. The clipboard holds `Ada, Alan` here.

| Code | What it does | Example | Result |
| --- | --- | --- | --- |
| `[CLIPBOARDUPPER]`, `[CLIPBOARDLOWER]` | Capitals or small letters. | `[CLIPBOARDUPPER][CLIPBOARD]` | `ADA, ALAN` |
| `[CLIPBOARDCAPWORDS]`, `[CLIPBOARDINVERSE]` | A capital on each word, or capitals and small letters swapped. | `[CLIPBOARDINVERSE][CLIPBOARD]` | `aDA, aLAN` |
| `[CLIPBOARDTRIM]` | Removes spaces and line breaks at both ends. | | |
| `[CLIPBOARDFIND="a" REPLACE="b"]` | Replaces text, whatever its case. `[CLIPBOARDFINDCASE=...]` looks at the case. | `[CLIPBOARDFIND="ada" REPLACE="Bob"][CLIPBOARD]` | `Bob, Alan` |
| `[PREPENDCLIPBOARD="text"]`, `[APPENDCLIPBOARD="text"]` | Adds text before or after. | `[PREPENDCLIPBOARD="To: "][CLIPBOARD]` | `To: Ada, Alan` |
| `[CLIPBOARDSPLIT=", "]` with `[SPLITPIECE=1]` | Cuts the clipboard at a separator and inserts one piece. Pieces count from 0. | `[CLIPBOARDSPLIT=", "][SPLITPIECE=1]` | `Alan` |

To repeat a line for each piece, use a loop. Without a `separator` it cuts at line breaks. The clipboard holds `Ada, Alan` again:

| Example | Result |
| --- | --- |
| `{{#split clipboard separator=","}}{{index}}. {{item}}; {{/split}}` | `1. Ada; 2. Alan; ` |

## Filters

A filter changes a value. Write it after a `|`: `{{clipboard | upper}}`. It works on `{{clipboard}}`, `{{selection}}`, `{{clip:1}}`, `{{popclip}}` and blanks such as `{{topic | upper}}`. One value takes one filter; with two, neither is applied.

| Filter | What it does | Clipboard | Result |
| --- | --- | --- | --- |
| `trim` | Removes spaces and line breaks at both ends. | `␣Ada␣␣` | `Ada` |
| `clean_spaces` | Turns runs of spaces into one. | `Ada␣␣␣Lovelace` | `Ada Lovelace` |
| `single_line` | Puts everything on one line. | `Ada⏎Lovelace` | `Ada Lovelace` |
| `upper` | Capitals. | `Ada` | `ADA` |
| `lower` | Small letters. | `Ada` | `ada` |
| `title` | A capital on each word. | `ada lovelace` | `Ada Lovelace` |
| `inverse` | Swaps capitals and small letters. | `Ada` | `aDA` |
| `reverse` | Writes the text backwards. | `Ada!` | `!adA` |
| `replace:old:new` | Replaces text. | `old and old` | `new and new` |
| `regex:[0-9]+:#` | Replaces what a pattern matches. | `room 101` | `room #` |
| `truncate:5` | Keeps the first characters and adds `…`. | `Ada Lovelace` | `Ada L…` |
| `split:,:1` | Cuts at a separator and keeps one piece, counted from 0. | `a,b,c` | `b` |
| `sort` | Sorts lines from A to Z. | `b⏎a` | `a⏎b` |
| `sort_desc` | Sorts lines from Z to A. | `a⏎b` | `b⏎a` |
| `dedup_lines` | Keeps one of each line. | `a⏎b⏎a` | `a⏎b` |
| `line_count` | Counts lines. | `a⏎b` | `2` |
| `word_count` | Counts words. | `Ada Lovelace` | `2` |
| `char_count` | Counts characters. | `Ada` | `3` |
| `strip_html` | Removes HTML tags. | `<b>Ada</b>` | `Ada` |
| `unescape_html` | Turns HTML codes into characters. | `Ada &amp; Alan` | `Ada & Alan` |
| `html_table_to_markdown` | Turns an HTML table into a Markdown table. | `<table><tr><th>A</th></tr><tr><td>1</td></tr></table>` | |
| `extract_urls` | Lists the web addresses. | `see https://example.com now` | `https://example.com` |
| `extract_emails` | Lists the e-mail addresses. | `to ada@example.com now` | `ada@example.com` |
| `json` | Quotes the text for JSON. | `say "hi"` | `"say \"hi\""` |
| `codeblock:sql` | Puts the text in a Markdown code block for that language. | `SELECT 1` | |

## How the text goes in

| Code | What it does |
| --- | --- |
| `[AUTOSUBMIT]` | Presses Enter after the text. PromptPro [asks once](command-deck.md) before it does. |
| `[CLIPBOARDONLY]` | Copies the text instead of inserting it. |
| `[MIMIC]` or `[MIMIC DELAY="20"]` | Types the text instead of pasting it, with a pause in milliseconds between characters. PromptPro asks before the first use, because a line break in the text presses Enter. |
| `[TAB]`, `[ENTER]`, `[SPACE]`, or `[TAB=2]` | Inserts a tab, a line break or a space, as often as the number says, up to 1000. `[KEYS="Tab\|Enter"]` inserts several in a row. |
| `{{file:...}}`, `[CLIPBOARDFROMFILE="..."]`, `[TOTEXTFILE="..."]` | Reads or writes a file. See [Command Deck](command-deck.md). |

---

[← Command Deck and command palette](command-deck.md) · [Manual home](README.md) · [Browser extension →](browser-extension.md)

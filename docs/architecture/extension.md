# Browser extension and native helper

The Chrome extension never talks to the desktop app's process. It talks to `promptpro-host` (`src-tauri/src/bin/promptpro_host.rs`), a small helper the browser starts through Chrome native messaging. The helper opens the same SQLite file as the app. Messages are JSON, each prefixed with its length as a 4-byte little-endian integer, over the helper's standard input and output. The helper opens no network port.

```mermaid
flowchart LR
  SP["Side panel<br/>sidepanel.js"] -- "chrome.runtime.sendMessage<br/>(action)" --> BG["Background worker<br/>background.js"]
  CS["Page script<br/>content.js"] <-- "insert text" --> BG
  BG -- "native messaging<br/>(type, JSON over stdio)" --> HOST["promptpro-host"]
  HOST --> DB[("promptpro.db<br/>SQLite")]
  APP["PromptPro app"] --> DB
```

When PromptPro starts, it writes the helper's manifest (`com.promptpro.host.json`) for Chrome, Chromium, Brave and Edge, so the extension needs no setup step (W-91). The manifest names the helper next to the app. When the app runs from a place that goes away (a download that macOS runs from a temporary folder, the disk image, or an AppImage), PromptPro keeps a copy of the helper in its data folder and the manifest names that copy.

The background worker answers only PromptPro's own pages. The picker frame may list prompts, resolve them, read the clipboard and send its three `PICKER_*` actions; everything else comes from the side panel. Content scripts on web pages are refused, and `tests/unit/brokerSender.test.ts` checks this against the real `background.js`.

The background worker's secret check uses the same rules as the app: `secret-rules.js` is a copy of `src/shared/secretRules.json`, loaded with `importScripts`. `tests/unit/extensionSecrets.test.ts` fails if the copy differs, and runs the shared secret fixtures through the real check.

`tests/unit/architectureMap.test.ts` checks the two tables below against `background.js` and `promptpro_host.rs`.

## Extension actions

The side panel sends these actions to the background worker. Actions with a helper request reach the app's database; the others stay inside the browser.

| Action | Helper request | Notes |
| --- | --- | --- |
| `CHECK_STATUS` | `ping` | Verified by W-108. The side panel shows "Host Active" when the helper answers and "Browser Local" when it does not. |
| `LIST_PROMPTS` | `list_prompts` | Verified by W-90 on Linux and macOS. |
| `SAVE_PROMPT` | `save_prompt` | Verified by W-90, and by W-108 without the helper, when the prompt is kept in the extension's own storage instead; saving with an existing id edits that prompt. A save, favourite or delete that does not reach the helper is also kept in `waitingChanges` and sent before the next listing or change (W-124). |
| `DELETE_PROMPT` | `delete_prompt` | Verified by W-93. |
| `TOGGLE_FAVORITE` | `toggle_favorite` | Verified by W-94. |
| `GET_THEME` | `get_theme` | Verified by W-151. The side panel and the DevTools tab ask for it when they open and when the person comes to them. A theme chosen while the helper cannot be reached is kept and sent later. |
| `SET_THEME` | `set_theme` | Verified by W-151. Takes `system`, `light` or `dark`. |
| `RESOLVE_TEMPLATE` | `resolve_template` | Verified by W-95. Fills a prompt's variables before it is inserted. |
| `COPY_TO_CLIPBOARD` | `copy_to_clipboard` | Verified by W-103. |
| `GET_CLIPBOARD` | `get_clipboard` | Verified by W-104. The helper leaves out text that looks like a secret. |
| `LOOKS_SECRET` | | Verified by W-108. Without the helper, the side panel reads the clipboard itself (the `clipboardRead` permission) and asks this before keeping a clip. |
| `INJECT_INTO_ACTIVE_TAB` | | Verified by W-96. Sends the text to the page script, which types it into the text box last clicked. |
| `ADD_IGNORED_DOMAIN` | | Verified by W-110. Adds one of your own blocked sites, kept in the extension: it takes a site or a full address and keeps its host name, and refuses text that is not a site with a reason. |
| `REMOVE_IGNORED_DOMAIN` | | Verified by W-110. Removes one of your own blocked sites. |
| `GET_SECURITY_STATUS` | | Verified by W-110. The side panel's Blocked sites dialog reads your sites and the built-in list from it. |
| `PICKER_CONTEXT` | | Verified by W-101. The in-page picker runs in its own extension frame (`picker/picker.html`) so the web page cannot read it. It is served only when it shows the one-time token that `background.js` makes when the user opens it, and only the first picker page to show that token; a picker a web page adds itself gets nothing (`tests/unit/pickerAccess.test.ts`). Its three actions are accepted only from that page and relayed to the top frame of its own tab. This one asks for the page's URL, title and selection. |
| `PICKER_CLOSE` | | Verified by W-101. Closes the picker frame. |
| `PICKER_RESULT` | | Verified by W-101. Hands the resolved text to the page script to insert, or to copy in clipboard-only mode. |

The actions marked "Verified by" are driven by an end-to-end test on Linux. On macOS, `tests/macos/sidepanel.macos.mjs` runs the same side panel and picker workflows (W-103 to W-106 and W-108 to W-110), which drive `CHECK_STATUS`, `LIST_PROMPTS`, `SAVE_PROMPT`, `DELETE_PROMPT`, `TOGGLE_FAVORITE`, `RESOLVE_TEMPLATE`, `COPY_TO_CLIPBOARD`, `GET_CLIPBOARD`, `LOOKS_SECRET`, `INJECT_INTO_ACTIVE_TAB`, `PICKER_CONTEXT`, `PICKER_RESULT`, `ADD_IGNORED_DOMAIN`, `REMOVE_IGNORED_DOMAIN` and `GET_SECURITY_STATUS`. No test drives the other actions yet.

The right-click menu item "PromptPro: Save Selection as Prompt" is not an action: the background worker handles it in `onContextMenuClicked`, which saves the selection through the helper's `save_prompt` under the category Saved. On a password manager, bank or sign-in site (`isIgnoredDomain`) it saves nothing, neither prompt nor clip, and the page's toast says why (W-109). W-97 and W-109 run that function; choosing the item in Chromium's own menu is checked by hand.

## Helper requests

The helper handles these request types. The extension sends all of them except `update_last_used` and `get_categories`.

| Request | Sent by the extension |
| --- | --- |
| `ping` | yes |
| `list_prompts` | yes |
| `get_prompt` | yes |
| `save_prompt` | yes |
| `delete_prompt` | yes |
| `toggle_favorite` | yes |
| `update_last_used` | no |
| `get_categories` | no |
| `resolve_template` | yes |
| `copy_to_clipboard` | yes |
| `get_clipboard` | yes |
| `get_theme` | yes |
| `set_theme` | yes |

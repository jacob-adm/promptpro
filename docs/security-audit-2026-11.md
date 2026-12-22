# Security audit, November 2026 (pass 1)

Scope: the desktop app (Tauri 1.5, Rust commands, webview), the browser extension (MV3), the native
messaging host, the template resolver, storage, import and folder sync, and dependencies.

Every fix below keeps the feature it touches. Clipboard history, shared and imported prompts, folder
sync, file directives, auto-submit and browser integration all stay.

Evidence levels:
- **Confirmed**: shown by a test or a command run during the audit.
- **Read**: follows from the code as written. A failing test that reproduces it is the first step of the fix.

## What is already sound

- The webview CSP is strict (`script-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`), and the
  Tauri allowlist is minimal.
- The native messaging manifest allows only the PromptPro extension origin.
- The picker runs in an extension frame, so the host page cannot read prompts, variables or clipboard
  text. Picker messages are checked against the picker URL.
- Prompt text is escaped before it goes into extension HTML (`escapeHtml`).
- File reads, file writes and auto-submit run only after the person allows that prompt in the app.
  Until then the extension gets a preview that reads and writes no file. An import allows nothing.
- Native host frames are capped at 10 MB. Clipboard text that looks like a secret is withheld.
- The app has no auto-updater, so there is no update channel to hijack.

## Findings

| ID | Severity | Evidence | Finding |
| :-- | :-- | :-- | :-- |
| S-01 | High | Read | An allowed prompt keeps its permission when a prompt it includes changes |
| S-02 | High | Confirmed | Invisible characters pass through clipboard history, imports, sync and inserts unseen |
| S-03 | Medium | Read | The extension broker serves privileged actions to any sender, including content scripts |
| S-04 | Medium | Read | An allowed `[TOTEXTFILE]` can write anywhere the user can, including startup files |
| S-05 | Medium | Confirmed | 14 npm advisories (11 high) with fixes available; Rust dependencies not scanned |
| S-06 | Low | Read | Placeholder `encrypt_data`/`decrypt_data` commands; key bytes not length-checked |
| S-07 | Low | Read | `save_text_file` writes to any path the webview sends |
| S-08 | Low | Read | The extension ID comes from a public key, so an unpacked copy can reach the host |
| S-09 | Info | Confirmed | Release builds are not signed or notarized |

### S-01: an allowed prompt keeps its permission when an included prompt changes

`permissions::is_allowed` fingerprints only the outer prompt text, using FNV-1a. `directives()`
follows includes, but the fingerprint does not cover them.

Suppose prompt A was allowed and includes prompt B. If B later gains `{{file:~/.ssh/id_rsa}}` or
`[AUTOSUBMIT]`, A still matches its stored fingerprint and runs the new directive without asking. B
can change through an import, folder sync, or the extension's `SAVE_PROMPT`. With auto-submit, the file
contents are sent to the chat site with no click.

**Fix.** Fingerprint the fully expanded text together with the list of directives, using SHA-256. Ask
again whenever either one changes. The approval dialog lists every file and which included prompt it
came from.

### S-02: invisible characters

The codebase does not handle zero-width characters (U+200B to U+200D, U+2060, U+FEFF), bidi controls
(U+202A to U+202E, U+2066 to U+2069) or Unicode tag characters (U+E0000 to U+E007F). The audit
searched for them and found no code that touches them.

Text copied from a page, an imported library or a synced file can therefore carry instructions that
the user cannot see but a model reads. This is how PromptPro could carry a prompt injection.

**Fix, keeping the text.**
1. Detect these characters in clips, prompts, imports, sync and resolved output.
2. Render them as visible markers in the editor, the picker, the side panel and previews.
3. Before inserting text that contains them, show a warning with **Strip and insert**, **Insert as is**
   and a per-source "always strip" setting.
4. When an import or sync adds such characters, it reports how many and in which prompts.

### S-03: the extension broker trusts every sender

`background.js` checks the sender only for the three `PICKER_*` actions. Every other action, including
`GET_CLIPBOARD`, `GET_CLIP_QUEUE`, `SAVE_PROMPT`, `DELETE_PROMPT`, `RESOLVE_TEMPLATE`,
`COPY_TO_CLIPBOARD` and `REMOVE_IGNORED_DOMAIN`, is answered for any sender. That includes content
scripts on the 16 matched sites, among them `github.com`, `x.com` and any `localhost` page.

The content script itself sends none of these actions. Chrome treats content scripts as untrusted,
because a compromised renderer on those sites can send messages as the content script. Combined with
S-01, a write through `SAVE_PROMPT` becomes a file read.

**Fix.** Allow each action only from the senders that use it:
- the side panel URL for library, clipboard and settings actions;
- the picker URL for `LIST_PROMPTS`, `RESOLVE_TEMPLATE`, `GET_CLIPBOARD` and `PICKER_*`;
- nothing from content scripts.

Add a test that sends each action as a content script and expects it to be refused.

### S-04: `[TOTEXTFILE]` writes anywhere once allowed

An allowed prompt can write to `~/.zshrc`, `~/Library/LaunchAgents` or the Windows Startup folder. A
prompt shared for its useful text can carry such a write, and the user approves a path string that is
easy to misread.

**Fix.**
- Show the resolved absolute path at approval.
- Write without an extra prompt only inside a folder the user chooses.
- Outside that folder, ask for each path.
- Refuse dotfiles and autostart locations unless the user confirms that exact path.

### S-05: dependencies

`npm audit --omit=dev` reports 14 advisories: 11 high, 2 moderate and 1 low, all with fixes available.
Two are direct dependencies (`react-router-dom` and `zod`). Most of the rest, such as `glob`,
`minimatch` and `postcss`, are build-time packages.

`cargo audit` was not run because it is not installed.

**Fix.** Update the dependencies, then add `npm audit` and `cargo audit` to the local CI gate so new
advisories fail the build.

### S-06: placeholder encryption

`encrypt_data` and `decrypt_data` return `encrypted:<plaintext>`, and their only caller,
`src/utils/encryption.ts`, is imported nowhere. Library keys are stored in the same database as the
data they protect. `EncryptionKey::from_bytes` panics if the key is not 32 bytes.

The README correctly says the database is not encrypted, so no claim is false today.

**Fix.** Remove the placeholder commands and `encryption.ts`. Check key length and return an error
instead of panicking. If encryption at rest is wanted, keep the key in the OS keychain and file it as
its own feature.

### S-07: `save_text_file` takes any path

The command writes wherever the webview tells it to. The CSP makes XSS in the webview unlikely, but
this command is what would turn such XSS into arbitrary file writes.

**Fix.** Open the save dialog in Rust so the path never comes from the webview.

### S-08: the extension ID is not a secret

The ID comes from the public `key` in `manifest.json`. Any unpacked extension that ships the same key
gets the same ID and passes the native host's `allowed_origins` check. Exploiting this needs developer
mode and a local install by the user.

**Fix.** Once the store listing exists, register the store ID and drop the `key` from the store build.
Document the developer-mode risk in the manual.

### S-09: unsigned releases

No signing identity or notarization is configured, so users cannot check that a build is genuine.

**Fix.** Add signing and notarization to the release-quality work for each OS.

**Status, December 2026.** Done for macOS: since 1.1.10 its files are signed with a Developer ID and
notarized by Apple. The Linux files are not signed.

## Pass 2

Pass 2 covered what pass 1 left out: clipboard capture, every Tauri command and SQL statement, every
HTML sink in the extension, the install and launch entries, and how a web page could reach the
extension.

### What is sound

- Every SQL statement is a fixed string with bound parameters. None is built with `format!` or by
  concatenation; `list_inbox` only chooses between two fixed strings.
- Every HTML template in the side panel, the picker and the content script escapes the data it
  interpolates (`escapeHtml`). The only values left unescaped are built from escaped parts or
  constants. Links are not built from data.
- Capture skips the clipboard when a password manager marks it private
  (`org.nspasteboard.ConcealedType`, `TransientType`, `x-kde-passwordManagerHint`), when it comes
  from an ignored app, and when it looks like a secret. The app's detector uses the shared,
  unanchored rules in `src/shared/secretRules.json`.
- The single-instance socket is in the user's data folder with mode `0600`, accepts three fixed
  commands, and times out a silent sender. Launch arguments are the same fixed set. No URL scheme or
  deep link is registered, so a web page cannot launch the app with arguments.
- Process launches use fixed programs (`open`, `xdg-open`, `explorer`, `reg`, the clipboard tools)
  with paths from the app, not from text. The Linux `.desktop` entry is a fixed template.
- Import adds prompts and contexts only. It writes no image paths, settings or approvals, so it allows
  no directive.
- A web page cannot message the extension: the manifest has no `externally_connectable`, the content
  script sends nothing to the background worker, and the worker refuses content scripts (S-03). The
  picker frame cannot be read by the page (W-101).

### Findings

| ID | Severity | Evidence | Finding |
| :-- | :-- | :-- | :-- |
| S-10 | Medium | Confirmed | The extension's secret check misses 9 of the 13 shared secret fixtures |
| S-11 | Low | Read | `export_prompts` and `import_prompts` take a path from the webview |
| S-12 | Info | Read | The Windows clipboard privacy formats are not recognised |

#### S-10: the extension's secret check is weaker than the app's

`isSensitiveClipboard` in `background.js` is a separate copy that only checks how the text starts.
Run against `src/shared/secretFixtures.json`, it misses 9 of 13 secrets that the app's detector
catches, with no false positives on the 13 clean samples. Examples: `export OPENAI_API_KEY=sk-…`, a key
inside JSON, an AWS secret access key, Stripe and Google API keys, a database URL with a password, a
bearer token and a `password:` line. The check guards the clip stream, Save Selection and the
clipboard fallback, so those secrets can be stored in the extension's clip history.

**Fix.** Load the shared `secretRules.json` in the extension, ship a copy inside `chrome-extension/`
with a test that the copy matches, and run the shared fixtures against the extension's check.

#### S-11: export and import take a path from the webview

`export_prompts(path)` writes and `import_prompts(path)` reads whatever path the interface sends. This
is the same weakness as S-07. It would matter only if script ran in the webview, which the CSP makes
unlikely.

**Fix.** Open the save and open dialogs in Rust, as `save_text_file` now does.

#### S-12: Windows clipboard privacy formats

Windows password managers mark private copies with `ExcludeClipboardContentFromMonitorProcessing`,
`CanIncludeInClipboardHistory` and `CanUploadToCloudClipboard`. They are not in `PRIVATE_MARKERS`.
PromptPro does not ship on Windows yet.

**Fix.** Add them with the Windows release work.

### Not covered

- A page-side probe written as an end-to-end test (a hostile page trying `chrome.runtime` and
  `postMessage`). The conclusion above rests on the manifest, the code and the existing W-101 and
  broker tests.
- The macOS `Info.plist` beyond the absence of URL schemes, and the Windows registry entries beyond
  the native-host keys under `HKCU` with fixed names.

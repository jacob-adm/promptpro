//! promptpro-cli: lists, shows and fills PromptPro prompts from a terminal, a script or an agent,
//! and checks text for secrets with the app's own rules. Those commands open the library read-only.
//! `add`, `edit`, `favorite` and `delete` change it, and the app can undo what they replace or delete.
//! `promptpro-cli mcp` offers the read-only operations as MCP tools, and with --allow-write also
//! adding, editing, restoring and marking favourites.

use promptpro_lib::db::{compute_diff, Database, DeletedPrompt, DiffLineType, Prompt, PromptVersion, Upsert, KEEP_DELETED_DAYS};
use promptpro_lib::{comparison, completion, transfer};
use promptpro_lib::permissions;
use promptpro_lib::resolver::{
    extract_variable_specs, is_sensitive_clipboard, needs_clipboard, parse_variable_spec, preview_with_clips, secret_findings, VariableSpec,
};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{self, BufRead, IsTerminal, Read, Write};

#[path = "../cli/compare.rs"]
mod compare;
#[path = "../cli/keep.rs"]
mod keep;
#[path = "../cli/keys.rs"]
mod keys;
#[path = "../cli/organize.rs"]
mod organize;
#[path = "../cli/wait.rs"]
mod wait;

/// Largest input read from stdin or a file, and largest MCP message.
const MAX_INPUT: usize = 1024 * 1024;
/// Largest export file `import` reads: a whole library, not one prompt.
const MAX_EXPORT: usize = 256 * 1024 * 1024;
/// Largest value given for one blank.
const MAX_VALUE: usize = 64 * 1024;
/// Exit status when `inspect` finds a secret.
const EXIT_FINDINGS: i32 = 1;
/// Exit status for every error: bad arguments, no such prompt, a missing blank, input too large, no library.
const EXIT_ERROR: i32 = 2;
/// Exit status when `edit --if-category` finds the prompt in another category.
const EXIT_ELSEWHERE: i32 = 3;

const USAGE: &str = "\
Usage: promptpro <command> [options]

Commands:
  list [--category NAME] [--context NAME] [--library NAME] [--search TEXT]
          [--favorites] [--sort updated|created|used|name|category] [--limit N]
                         List the prompts in your library, favourites first, or
                         in the order --sort names. --limit shows the first N.
  show <prompt>          Print a prompt and its blanks
  use <prompt> [--set NAME=VALUE]... [--clip FILE]... [--clipboard]
                         Fill a prompt's blanks and print the result.
                         Text piped in is used as the clipboard and selection.
                         Each --clip FILE fills the next [POPCLIP], in order.
  inspect [FILE | -]     Check text for secrets with PromptPro's rules.
                         Exits 1 when something looks like a secret.
  add [FILE | -] [--category NAME] [--context NAME] [--favorite]
                         Add a prompt. Its text comes from a file or is piped in.
                         Prints the new prompt's id.
  edit <prompt> [FILE | -] [--append] [--category NAME] [--context NAME]
          [--if-category NAME]
                         Replace a prompt's text, or move it to another category
                         or context. Without a file, --category and --context
                         leave the text as it is.
                         --append adds the text on a new line at the end instead.
                         --if-category changes the prompt only while it is in that
                         category; otherwise nothing changes and it exits 3.
                         The app keeps the old text in the prompt's history.
  wait --category NAME [--context NAME] [--take CATEGORY] [--timeout SECONDS]
                         Wait until a prompt is in a category or context, then
                         print it. One that is already there is printed at once,
                         the one unchanged for longest first. --take moves it to
                         another category, so only one of those waiting gets it.
                         Exits 4 when none came before --timeout.
  favorite <prompt> [--off]
                         Mark a prompt as a favourite, or unmark it with --off
  delete <prompt>        Delete a prompt. It can be restored for 30 days.
  category [list]        List the categories and how many prompts each holds
  category rename <category> NAME [--merge]
                         Rename a category and its subcategories. --merge puts
                         its prompts in a category that already exists.
  context [list]         List the contexts and how many prompts each holds
  context create NAME    Create a context
  context rename <context> NAME
                         Rename a context
  context delete <context> [--yes]
                         Delete a context. Its prompts move to Default Context,
                         which needs --yes.
  library [list]         List the libraries and how many prompts each holds
  library create NAME [--description TEXT]
                         Create a library, a named group of prompts
  library add <library> <prompt>
                         Put a prompt in a library
  library remove <library> <prompt>
                         Take a prompt out of a library. It is not deleted.
  checkpoint <prompt> [--note TEXT]
                         Keep the prompt's text as it is now as a version that is
                         never dropped, with a note
  history <prompt> [--show N | --diff N]
                         List the earlier versions kept of a prompt, print
                         version N, or compare it with the text as it is now
  history --deleted      List the deleted prompts that can be restored
  restore <prompt> N     Bring back version N. The text it replaces is kept too.
  restore --deleted <prompt>
                         Bring back a deleted prompt with its history
  pin [list]             List the pinned clips. The numbers are those of
                         [PINNEDITEM=N].
  pin add [FILE | -]     Pin a text from a file, or piped in
  pin remove N           Unpin clip N, which removes it for good
  inbox [list] [--trash] [--limit N]
                         List what was copied, the newest first, or the trash
  inbox show <item>      Print an item's text. <item> is the start of its id or
                         words from its first line.
  inbox save <item> [--category NAME]
                         Save an item as a prompt. It stays in the Inbox too.
  inbox delete <item>    Move an item to the Inbox trash
  inbox restore <item>   Bring an item back from the Inbox trash
  backup [--list]        Copy the library to its backups folder, the app's own for
                         the app's library, and print where. The newest 14
                         made by hand are kept. Pictures in the Inbox are not copied.
                         --list lists the backups.
  export [FILE | -] [--force]
                         Write every prompt and context as the app's export file,
                         to FILE or standard output. --force replaces a file.
  import [FILE | -] [--dry-run]
                         Add the prompts of an export file, and update those it
                         has a newer edit of. Nothing is deleted.
                         --dry-run says what would change and changes nothing.
  compare <prompt> [<other prompt>] [--version N] --model MODEL [--url URL]
          [--input FILE]... [--inputs FILE | -] [--set NAME=VALUE]... [--save]
          [--allow-remote] [--yes]
                         Give two prompts the same inputs on one model, pick
                         the better answers without being told which prompt wrote
                         them, and see whether the result could be chance.
                         Each --input FILE is one input, used as the clipboard.
                         --inputs FILE holds many, one on each line, or longer
                         ones with a line of --- between them; - reads them
                         from standard input.
                         --version compares a prompt with its earlier version N.
                         --save keeps the answers for picking in the app.
                         MODEL is ollama:NAME, lmstudio:NAME, llamacpp:NAME,
                         jan:NAME, vllm:NAME, api:NAME with --url for any other
                         server with the OpenAI-style chat API, or
                         'program:COMMAND' for a program that reads a prompt on
                         standard input and prints an answer.
                         Another computer gets the text only with --allow-remote.
                         Paid services, with your own key: claude, openai, gemini,
                         mistral, xai, groq, deepseek, openrouter, together,
                         fireworks, cerebras, perplexity, cohere, huggingface;
                         for example openai:NAME. It asks before sending; --yes
                         answers yes.
  key set|remove <service or host> | key list
                         Keep a key for compare in the system keychain. set asks
                         for it without showing it, or reads it from stdin.
  completion zsh|bash|fish
                         Print a script that lets Tab finish commands, prompts,
                         blanks and their choices. Its first lines say how to use it.
  mcp [--allow-write]    Offer list, show, use, inspect, history and wait as MCP
                         tools on stdin and stdout. --allow-write adds tools that
                         add, edit, restore and mark prompts; none deletes.

Every command except completion and mcp takes --json for one JSON object on stdout.

<prompt> is a prompt's id, the start of its id (4 or more characters),
or words from its first line.

Only add, edit, favorite, delete, checkpoint, restore, import, compare --save,
wait --take, mcp --allow-write and what creates, renames, adds, saves, removes,
deletes or restores a category, context, library, pinned clip or Inbox item
change your library. Set PROMPTPRO_DB_PATH to use a library other than the app's.

Exit status: 0 success, 1 a secret was found (inspect), 2 an error,
3 the prompt is not in the category given with --if-category (edit),
4 no prompt came in time (wait).
";

#[derive(Debug, PartialEq)]
struct CliError(String);

impl<T: std::fmt::Display> From<T> for CliError {
    fn from(e: T) -> Self {
        CliError(e.to_string())
    }
}

/// A size limit as people write it: 1 MiB, 64 KiB.
fn size(bytes: usize) -> String {
    if bytes % (1024 * 1024) == 0 {
        format!("{} MiB", bytes / (1024 * 1024))
    } else {
        format!("{} KiB", bytes / 1024)
    }
}

fn err<T>(msg: impl Into<String>) -> Result<T, CliError> {
    Err(CliError(msg.into()))
}

// ---------- the library ----------

fn library_path() -> Result<std::path::PathBuf, CliError> {
    match std::env::var_os("PROMPTPRO_DB_PATH") {
        Some(p) if !p.is_empty() => Ok(std::path::PathBuf::from(p)),
        _ => Database::default_db_location().map_err(CliError::from),
    }
}

fn open_library() -> Result<Database, CliError> {
    let path = library_path()?;
    Database::open_read_only(&path).map_err(|e| {
        let why = e.to_string();
        // db.rs already names the path when the file is missing.
        if why.contains(&path.display().to_string()) {
            CliError(format!("{}. Open PromptPro once to create it.", why))
        } else {
            CliError(format!("cannot read the library at {}: {}. Open PromptPro once to create it.", path.display(), why))
        }
    })
}

/// Opens the library to change it. Unlike the app, it never creates one.
fn open_library_to_write() -> Result<Database, CliError> {
    open_library()?; // says what to do when there is none
    let path = library_path()?;
    Database::from_path(path.clone()).map_err(|e| CliError(format!("cannot write to the library at {}: {}", path.display(), e)))
}

fn title(p: &Prompt) -> String {
    p.text.lines().map(str::trim).find(|l| !l.is_empty()).unwrap_or("").to_string()
}

fn short_id(p: &Prompt) -> String {
    p.id.chars().take(8).collect()
}

/// Library text as a terminal can show it: a control character other than a line break or a tab is
/// spelled out (`\x1b`, `\u{9b}`), so a shared or imported prompt cannot clear the screen, retitle the
/// window or write the clipboard. A carriage return that ends a line (Windows line breaks) stays.
/// `use` gives the text as it is, and `--json` escapes.
fn visible(text: &str) -> String {
    spell(text, true)
}

/// One line of library text for a table or a message: visible, line breaks spelled out, at most N characters.
fn one_line(text: &str, n: usize) -> String {
    truncate(&spell(text, false), n)
}

fn spell(text: &str, keep_lines: bool) -> String {
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        let ends_line = c == '\n' || (c == '\r' && matches!(chars.peek(), Some('\n') | None));
        match c {
            '\t' => out.push(c),
            _ if ends_line && keep_lines => out.push(c),
            '\r' if ends_line => {} // the line break after it is spelled out once
            '\n' => out.push_str("\\n"),
            c if c.is_control() && (c as u32) < 0x80 => out.push_str(&format!("\\x{:02x}", c as u32)),
            c if c.is_control() => out.push_str(&format!("\\u{{{:x}}}", c as u32)),
            c => out.push(c),
        }
    }
    out
}

fn truncate(s: &str, n: usize) -> String {
    if s.chars().count() <= n {
        s.to_string()
    } else {
        format!("{}…", s.chars().take(n - 1).collect::<String>())
    }
}

/// The blanks a person fills in, once each, in the order they first appear (system values and
/// includes are left out by the app's own scan).
fn blanks(text: &str) -> Vec<VariableSpec> {
    // `{{file:path}}` is a file directive, not a blank, although the scan lists it.
    extract_variable_specs(text).into_iter().filter(|s| !s.raw.trim().to_lowercase().starts_with("file:")).collect()
}

/// The `{{...}}` tokens in a prompt, parsed the way the app parses them.
fn tokens(text: &str) -> Vec<VariableSpec> {
    let mut found = Vec::new();
    let mut rest = text;
    while let Some(start) = rest.find("{{") {
        let after = &rest[start + 2..];
        let Some(end) = after.find("}}") else { break };
        if let Some(spec) = parse_variable_spec(&after[..end]) {
            found.push(spec);
        }
        rest = &after[end + 2..];
    }
    found
}

/// Whether filling the prompt needs clipboard or selection text: the app's own clipboard test, or a
/// selection token (piped text is used as both).
fn uses_clipboard(text: &str) -> bool {
    needs_clipboard(text)
        || text.to_uppercase().contains("[SELECTION]")
        || tokens(text).iter().any(|s| s.name.eq_ignore_ascii_case("selection"))
}

fn blank_json(s: &VariableSpec) -> Value {
    json!({ "name": s.name, "default": s.default_value, "options": s.options })
}

/// Finds one prompt by id, the start of its id, or words from its first line.
fn find_prompt<'a>(prompts: &'a [Prompt], reference: &str) -> Result<&'a Prompt, CliError> {
    let r = reference.trim();
    if r.is_empty() {
        return err("name a prompt: its id, the start of its id, or words from its first line");
    }
    if let Some(p) = prompts.iter().find(|p| p.id == r) {
        return Ok(p);
    }
    let lower = r.to_lowercase();
    // Tried in order: the start of the id, the whole first line, the start of the first line,
    // words anywhere in the first line. So `summarise` picks "Summarise {{topic}}" over "Read it and
    // summarise it".
    let tiers: [&dyn Fn(&Prompt) -> bool; 4] = [
        &|p| r.chars().count() >= 4 && p.id.to_lowercase().starts_with(&lower),
        &|p| title(p).to_lowercase() == lower,
        &|p| title(p).to_lowercase().starts_with(&lower),
        &|p| title(p).to_lowercase().contains(&lower),
    ];
    for matches in tiers.iter() {
        let found: Vec<&Prompt> = prompts.iter().filter(|p| matches(p)).collect();
        match found.len() {
            0 => continue,
            1 => return Ok(found[0]),
            n => {
                let list: Vec<String> =
                    found.iter().take(5).map(|p| format!("  {}  {}", one_line(&short_id(p), 8), one_line(&title(p), 60))).collect();
                let more = if n > 5 { format!("\n  … and {} more", n - 5) } else { String::new() };
                return err(format!("'{}' matches {} prompts; use more words or the id:\n{}{}", r, n, list.join("\n"), more));
            }
        }
    }
    if r.chars().count() < 4 && prompts.iter().any(|p| p.id.to_lowercase().starts_with(&lower)) {
        return err(format!("'{}' is too short: an id start needs at least 4 characters", r));
    }
    err(format!("no prompt matches '{}'. {}", r, LIST_HINT))
}

/// How to see the prompts, said to a person at a terminal; MCP replies say it in MCP terms.
const LIST_HINT: &str = "Run `promptpro list` to see your prompts.";

// ---------- operations shared by the commands and the MCP tools ----------

#[derive(Default)]
struct ListFilter {
    category: Option<String>,
    context: Option<String>,
    library: Option<String>,
    search: Option<String>,
    favorites: bool,
    sort: Option<String>,
    limit: Option<usize>,
}

/// The orders `list --sort` knows.
const SORTS: [&str; 5] = ["updated", "created", "used", "name", "category"];

fn op_list(db: &Database, f: &ListFilter) -> Result<Value, CliError> {
    let contexts = organize::contexts(db)?;
    let context = f.context.as_ref().map(|c| organize::named(contexts.clone(), "context", c)).transpose()?.map(|(id, _)| id);
    let library = f.library.as_ref().map(|l| organize::named(organize::libraries(db)?, "library", l)).transpose()?;
    let inside = library.map(|(id, _)| db.library_prompt_ids(&id)).transpose()?;
    if f.limit == Some(0) {
        return err("the limit is 1 or more");
    }
    let mut prompts = db.get_prompts()?;
    prompts.retain(|p| {
        f.category.as_ref().map_or(true, |c| p.category.to_lowercase() == c.trim().to_lowercase())
            && context.as_ref().map_or(true, |c| p.context_id == *c)
            && inside.as_ref().map_or(true, |ids| ids.contains(&p.id))
            && f.search.as_ref().map_or(true, |q| p.text.to_lowercase().contains(&q.to_lowercase()))
            && (!f.favorites || p.is_favorite)
    });
    // Every sort is stable, so prompts that are equal keep the app's order: the last changed first.
    match f.sort.as_deref() {
        None => prompts.sort_by_key(|p| !p.is_favorite),
        Some("updated") => {}
        Some("created") => prompts.sort_by_key(|p| std::cmp::Reverse(p.created_at)),
        Some("used") => prompts.sort_by_key(|p| std::cmp::Reverse(p.last_used)), // never used comes last
        Some("name") => prompts.sort_by_cached_key(|p| title(p).to_lowercase()),
        Some("category") => prompts.sort_by_cached_key(|p| (p.category.to_lowercase(), title(p).to_lowercase())),
        Some(other) => return err(format!("'{}' is not an order; use one of: {}", other, SORTS.join(", "))),
    }
    let matching = prompts.len();
    prompts.truncate(f.limit.unwrap_or(usize::MAX));
    let items: Vec<Value> = prompts
        .iter()
        .map(|p| {
            json!({
                "id": p.id,
                "title": title(p),
                "category": p.category,
                "context": context_name(&contexts, p),
                "favorite": p.is_favorite,
                "last_used": p.last_used,
                "blanks": blanks(&p.text).iter().map(|s| s.name.clone()).collect::<Vec<_>>(),
                "uses_clipboard": uses_clipboard(&p.text),
            })
        })
        .collect();
    Ok(json!({ "count": items.len(), "matching": matching, "prompts": items }))
}

/// The name of a prompt's context.
fn context_name<'a>(contexts: &'a [(String, String)], p: &Prompt) -> Option<&'a str> {
    contexts.iter().find(|(id, _)| *id == p.context_id).map(|(_, name)| name.as_str())
}

fn op_show(db: &Database, reference: &str) -> Result<Value, CliError> {
    let prompts = db.get_prompts()?;
    let p = find_prompt(&prompts, reference)?;
    Ok(json!({
        "id": p.id,
        "title": title(p),
        "category": p.category,
        "context": context_name(&organize::contexts(db)?, p),
        "favorite": p.is_favorite,
        "text": p.text,
        "blanks": blanks(&p.text).iter().map(blank_json).collect::<Vec<_>>(),
        "uses_clipboard": uses_clipboard(&p.text),
    }))
}

fn op_use(
    db: &Database,
    reference: &str,
    values: &HashMap<String, String>,
    clipboard: Option<String>,
    clips: &[String],
) -> Result<Value, CliError> {
    let prompts = db.get_prompts()?;
    fill(db, find_prompt(&prompts, reference)?, values, clipboard, clips)
}

/// The start of the message for too few clips; each way in adds how to give them.
const TOO_FEW_CLIPS: &str = "this prompt takes";
const NO_SUCH_CLIP: &str = "this prompt uses clip";

/// Whether the prompt uses the clipboard or selection besides its [POPCLIP] codes and numbered clips, which can use clips instead.
fn needs_text(text: &str) -> bool {
    static POP: std::sync::OnceLock<regex::Regex> = std::sync::OnceLock::new();
    let pop = POP.get_or_init(|| regex::Regex::new(r"(?i)\[(?:POPCLIP|CLIPBOARD\([1-9]\d*\))\]|\{\{\s*(?:popclip\b|clip:\s*[1-9])[^{}]*\}\}").expect("pop pattern compiles"));
    uses_clipboard(&pop.replace_all(text, ""))
}

/// Fills a prompt. Its [POPCLIP] codes take `clips` in order or, when none are given, the clipboard text as one clip.
fn fill(db: &Database, p: &Prompt, values: &HashMap<String, String>, clipboard: Option<String>, clips: &[String]) -> Result<Value, CliError> {
    let specs = blanks(&p.text);
    let names: Vec<&str> = specs.iter().map(|s| s.name.as_str()).collect();
    let mut unknown: Vec<&String> = values.keys().filter(|k| !names.contains(&k.as_str())).collect();
    unknown.sort();
    if !unknown.is_empty() {
        let has = if names.is_empty() { "it has no blanks".to_string() } else { format!("its blanks are {}", names.join(", ")) };
        let list: Vec<&str> = unknown.iter().map(|s| s.as_str()).collect();
        return err(format!("the prompt has no blank named {}; {}", list.join(", "), has));
    }
    // A choice matches regardless of case and is filled in as the prompt writes it: Short is short.
    let mut values = values.clone();
    for s in &specs {
        if let Some(v) = values.get_mut(&s.name) {
            if v.len() > MAX_VALUE {
                return err(format!("the value for {} is longer than {}", s.name, size(MAX_VALUE)));
            }
            if !s.options.is_empty() {
                match s.options.iter().find(|o| o.to_lowercase() == v.to_lowercase()) {
                    Some(o) => *v = o.clone(),
                    None => return err(format!("{} must be one of: {}", s.name, s.options.join(", "))),
                }
            }
        }
    }
    let missing: Vec<&str> = specs
        .iter()
        .filter(|s| s.default_value.is_none() && !values.contains_key(&s.name))
        .map(|s| s.name.as_str())
        .collect();
    if !missing.is_empty() {
        let hint: Vec<String> = missing.iter().map(|m| format!("--set {}=…", m)).collect();
        let each = if missing.len() == 1 { "it" } else { "each" };
        return err(format!("missing a value for {}. Give {} with {}", missing.join(", "), each, hint.join(" ")));
    }
    if needs_text(&p.text) && clipboard.is_none() {
        return err("this prompt uses the clipboard or selection: pipe the text in, or add --clipboard");
    }
    // Piped text also counts as one clip, whether or not the prompt pops it.
    let clipboard_is_the_clip = clips.is_empty();
    let clips = if clipboard_is_the_clip { clipboard.as_slice() } else { clips }.to_vec();
    // The clipboard text is always given, even when empty: with none, the app's resolver would
    // read the system clipboard itself.
    let clip = clipboard.unwrap_or_default();
    let queue = [clip.clone()];
    let res = preview_with_clips(&p.text, &values, Some(&clip), Some(&queue), &clips, Some(db));
    if res.popped.len() < res.clips_needed {
        let had = res.popped.len();
        let takes = if res.clips_needed == 1 { "a clip".to_string() } else { format!("{} clips", res.clips_needed) };
        let given = match had { 0 => "none was".to_string(), 1 => "1 was".to_string(), n => format!("{n} were") };
        return err(format!("{TOO_FEW_CLIPS} {takes}, and {given} given"));
    }
    if let Some(n) = res.missing_clip {
        return err(format!("{NO_SUCH_CLIP} {n}, and {} {} given", clips.len(), if clips.len() == 1 { "was" } else { "were" }));
    }
    let used = res.popped.len().max(res.highest_clip);
    if clips.len() > used && !clipboard_is_the_clip {
        return err(format!("{} clips were given, and the prompt takes {}: it has one [POPCLIP] for each clip it takes", clips.len(), used));
    }
    if let Some(why) = res.problems.first() {
        return err(why.clone());
    }
    if let Some(token) = res.bad_dates.first() {
        return err(format!("{} has a date format that does not exist; correct it in the prompt, for example [DATE FORMAT=\"YYYY-MM-DD\"]", token));
    }
    // Each kind once, in the order first found: two passwords are still one kind of secret.
    let mut kinds: Vec<String> = Vec::new();
    for f in secret_findings(&res.text) {
        if !kinds.contains(&f.kind) {
            kinds.push(f.kind);
        }
    }
    Ok(json!({
        "id": p.id,
        "title": title(p),
        "text": res.text,
        "files_not_read": res.file_reads,
        "files_not_written": res.file_writes,
        "contains_secret": !kinds.is_empty(),
        "secret_kinds": kinds,
    }))
}

/// A prompt's text as it will be stored: one final line break dropped, and never blank.
fn checked_text(text: String) -> Result<String, CliError> {
    let text = drop_final_line_break(text);
    if text.trim().is_empty() {
        return err("the text is empty: nothing was changed");
    }
    if text.contains('\0') {
        return err("the text holds a NUL character, so it is not plain text: nothing was changed");
    }
    Ok(text)
}

fn checked_category(name: &str) -> Result<String, CliError> {
    let name = name.trim();
    if name.is_empty() || name.chars().any(char::is_control) {
        return err("the category needs a name on one line");
    }
    Ok(name.to_string())
}

/// What a write reports: the prompt, and what its text would do or holds.
fn written(db: &Database, p: &Prompt) -> Value {
    let mut kinds: Vec<String> = Vec::new();
    for f in secret_findings(&p.text) {
        if !kinds.contains(&f.kind) {
            kinds.push(f.kind);
        }
    }
    json!({
        "id": p.id,
        "title": title(p),
        "category": p.category,
        "favorite": p.is_favorite,
        "asks_before_use": !permissions::is_allowed(db, &p.text),
        "secret_kinds": kinds,
    })
}

fn op_add(db: &Database, text: String, category: Option<&str>, context: Option<&str>, favorite: bool) -> Result<Value, CliError> {
    let now = chrono::Utc::now();
    let p = Prompt {
        id: uuid::Uuid::new_v4().to_string(),
        user_id: "default".into(),
        text: checked_text(text)?,
        category: checked_category(category.unwrap_or("General"))?,
        context_id: context.map_or(Ok("default".into()), |c| organize::named(organize::contexts(db)?, "context", c).map(|(id, _)| id))?,
        created_at: now,
        updated_at: now,
        is_favorite: favorite,
        last_used: None,
    };
    db.create_prompt(&p)?;
    Ok(written(db, &p))
}

/// What an edit changes. A text or category that is None stays as it is.
#[derive(Debug, Default)]
struct Edit {
    text: Option<String>,
    /// `text` goes on a new line at the end instead of replacing the prompt's text.
    append: bool,
    category: Option<String>,
    /// Move the prompt to this context.
    context: Option<String>,
    /// Change the prompt only while it is in this category.
    if_category: Option<String>,
}

/// The prompt as `edit` makes it.
fn edited(db: &Database, old: &Prompt, edit: Edit) -> Result<Prompt, CliError> {
    let mut p = old.clone();
    if let Some(text) = edit.text.map(checked_text).transpose()? {
        p.text = match edit.append {
            true if old.text.ends_with('\n') => format!("{}{}", old.text, text),
            true => format!("{}\n{}", old.text, text),
            false => text,
        };
        if edit.append && p.text.len() > MAX_INPUT {
            return err(format!("the prompt would be larger than {}: nothing was changed", size(MAX_INPUT)));
        }
    }
    if let Some(c) = edit.category {
        p.category = checked_category(&c)?;
    }
    if let Some(c) = edit.context {
        p.context_id = organize::named(organize::contexts(db)?, "context", &c)?.0;
    }
    Ok(p)
}

/// Changes a prompt. `changed` is false when it already was that way, and when it is not in the category
/// the edit asks for; then `elsewhere` is true and `category` says where it is. `before_write` gets the
/// prompt as it was and as it will be. No other program writes in between, so two edits at the same
/// moment both count.
fn op_edit(db: &Database, reference: &str, edit: Edit, before_write: impl FnOnce(&Prompt, &Prompt) -> Result<(), CliError>) -> Result<Value, CliError> {
    db.write_alone(|| {
        let prompts = db.get_prompts()?;
        let old = find_prompt(&prompts, reference)?;
        let wanted = edit.if_category.as_deref().map(checked_category).transpose()?;
        let elsewhere = wanted.is_some_and(|c| old.category.to_lowercase() != c.to_lowercase());
        let mut p = edited(db, old, edit)?; // a wrong text or category is an error wherever the prompt is
        if elsewhere {
            p = old.clone();
        }
        let changed = p != *old;
        if changed {
            p.updated_at = chrono::Utc::now();
            before_write(old, &p)?;
            db.update_prompt(&p)?;
        }
        let mut v = written(db, &p);
        v["changed"] = json!(changed);
        v["elsewhere"] = json!(elsewhere);
        Ok(v)
    })
}

/// What to say when the prompt was not in the category the edit asked for.
fn not_there(v: &Value, wanted: &str) -> String {
    format!("nothing was changed: the prompt is in {}, not in {}", one_line(v["category"].as_str().unwrap_or(""), 60), one_line(wanted.trim(), 60))
}

/// Gives a prompt the text of its version `n`. `before_write` is as in `op_edit`.
fn op_restore(db: &Database, reference: &str, n: i32, before_write: impl FnOnce(&Prompt, &Prompt) -> Result<(), CliError>) -> Result<Value, CliError> {
    db.write_alone(|| {
        let prompts = db.get_prompts()?;
        let p = find_prompt(&prompts, reference)?;
        let version = find_version(db.get_prompt_versions(&p.id)?, n)?;
        let back = Prompt { text: version.content, updated_at: chrono::Utc::now(), ..p.clone() };
        let changed = back.text != p.text;
        if changed {
            before_write(p, &back)?;
            db.update_prompt(&back)?;
        }
        let mut v = written(db, &back);
        v["changed"] = json!(changed);
        v["version"] = json!(n);
        Ok(v)
    })
}

/// The versions kept of a prompt, newest first, each by its first line; or one version with its text.
fn op_history(db: &Database, reference: &str, version: Option<i32>) -> Result<Value, CliError> {
    let prompts = db.get_prompts()?;
    let p = find_prompt(&prompts, reference)?;
    let versions = db.get_prompt_versions(&p.id)?;
    if let Some(n) = version {
        let v = find_version(versions, n)?;
        return Ok(json!({ "id": p.id, "version": n, "saved": v.timestamp, "note": v.notes, "text": v.content }));
    }
    let versions: Vec<Value> =
        versions.iter().map(|v| json!({ "version": v.version_number, "saved": v.timestamp, "note": v.notes, "first_line": first_line(&v.content) })).collect();
    Ok(json!({ "id": p.id, "title": title(p), "versions": versions }))
}

fn op_favorite(db: &Database, reference: &str, on: bool) -> Result<Value, CliError> {
    db.write_alone(|| {
        let prompts = db.get_prompts()?;
        let p = find_prompt(&prompts, reference)?;
        if p.is_favorite != on {
            db.toggle_favorite(&p.id)?;
        }
        Ok(json!({ "id": p.id, "title": title(p), "favorite": on, "changed": p.is_favorite != on }))
    })
}

fn op_delete(db: &Database, reference: &str) -> Result<Value, CliError> {
    let prompts = db.get_prompts()?;
    let p = find_prompt(&prompts, reference)?;
    db.delete_prompt(&p.id)?;
    Ok(json!({ "id": p.id, "title": title(p), "deleted": true, "restorable_days": KEEP_DELETED_DAYS }))
}

fn op_inspect(text: &str) -> Value {
    let findings = secret_findings(text);
    json!({ "secrets_found": !findings.is_empty(), "findings": findings })
}

// ---------- input ----------

fn read_limited(mut r: impl Read, what: &str) -> Result<String, CliError> {
    let mut buf = Vec::new();
    r.by_ref().take(MAX_INPUT as u64 + 1).read_to_end(&mut buf)?;
    if buf.len() > MAX_INPUT {
        return err(format!("{} is larger than {}", what, size(MAX_INPUT)));
    }
    Ok(String::from_utf8_lossy(&buf).into_owned())
}

/// Text to store, from a file or stdin. Unlike `read_limited` it refuses bytes that are not UTF-8,
/// so a prompt is never saved with characters replaced.
fn read_to_store(file: Option<&str>) -> Result<String, CliError> {
    read_text(file, MAX_INPUT)
}

fn read_text(file: Option<&str>, limit: usize) -> Result<String, CliError> {
    let (r, what): (Box<dyn Read>, &str) = match file {
        None if io::stdin().is_terminal() => return err("give the text: name a file, or pipe it in"),
        None | Some("-") => (Box::new(io::stdin().lock()), "the input"),
        Some(path) => (Box::new(std::fs::File::open(path).map_err(|e| CliError(format!("cannot read {}: {}", path, e)))?), path),
    };
    let mut buf = Vec::new();
    r.take(limit as u64 + 1).read_to_end(&mut buf).map_err(|e| CliError(format!("cannot read {}: {}", what, e)))?;
    if buf.len() > limit {
        return err(format!("{} is larger than {}", what, size(limit)));
    }
    String::from_utf8(buf).map_err(|_| CliError(format!("{} is not UTF-8 text: nothing was changed", what)))
}

fn read_stdin() -> Result<String, CliError> {
    read_limited(io::stdin().lock(), "the input")
}

// ---------- the commands ----------

struct Args {
    json: bool,
    rest: Vec<String>,
}

fn split_json_flag(args: &[String]) -> Args {
    Args { json: args.iter().any(|a| a == "--json"), rest: args.iter().filter(|a| *a != "--json").cloned().collect() }
}

fn take_value(rest: &[String], i: &mut usize, flag: &str) -> Result<String, CliError> {
    *i += 1;
    rest.get(*i).cloned().ok_or_else(|| CliError(format!("{} needs a value", flag)))
}

/// JSON on standard output. JSON escapes the control characters below U+0020; DEL and the C1 codes
/// (U+007F to U+009F) are escaped too, so no prompt's text can act on a terminal that shows it.
fn emit(v: &Value) -> Result<(), CliError> {
    let text = serde_json::to_string_pretty(v)?;
    let escaped: String = text.chars().map(|c| if ('\u{7f}'..='\u{9f}').contains(&c) { format!("\\u{:04x}", c as u32) } else { c.to_string() }).collect();
    println!("{}", escaped);
    Ok(())
}

/// The program that reads the output may stop early, as `head` does. That is no fault, so it ends this
/// program without a word; the exit code is the one shells give for it. Any other failure is still told.
fn end_quietly_when_nobody_reads() {
    let usual = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let said = info.payload().downcast_ref::<String>().map(String::as_str).unwrap_or("");
        if closed_pipe(said) {
            std::process::exit(141);
        }
        usual(info);
    }));
}

fn closed_pipe(said: &str) -> bool {
    let codes: &[&str] = if cfg!(windows) { &["(os error 109)", "(os error 232)"] } else { &["(os error 32)"] };
    said.starts_with("failed printing to stdout") && codes.iter().any(|c| said.ends_with(c))
}

fn cmd_list(args: &[String]) -> Result<i32, CliError> {
    let a = split_json_flag(args);
    let mut f = ListFilter::default();
    let mut i = 0;
    while i < a.rest.len() {
        match a.rest[i].as_str() {
            "--category" => f.category = Some(take_value(&a.rest, &mut i, "--category")?),
            "--context" => f.context = Some(take_value(&a.rest, &mut i, "--context")?),
            "--library" => f.library = Some(take_value(&a.rest, &mut i, "--library")?),
            "--sort" => f.sort = Some(take_value(&a.rest, &mut i, "--sort")?),
            "--limit" => {
                let n = take_value(&a.rest, &mut i, "--limit")?;
                f.limit = Some(n.parse().map_err(|_| CliError(format!("--limit needs a number, not '{}'", n)))?);
            }
            "--search" => f.search = Some(take_value(&a.rest, &mut i, "--search")?),
            "--favorites" | "--favourites" => f.favorites = true,
            other => return err(format!("list does not take {}", other)),
        }
        i += 1;
    }
    let v = op_list(&open_library()?, &f)?;
    if a.json {
        emit(&v)?;
        return Ok(0);
    }
    let prompts = v["prompts"].as_array().cloned().unwrap_or_default();
    if prompts.is_empty() {
        let filtered = f.category.is_some() || f.context.is_some() || f.library.is_some() || f.search.is_some() || f.favorites;
        println!("{}", if filtered { "No prompts match." } else { "The library has no prompts yet." });
        return Ok(0);
    }
    let width = prompts.iter().map(|p| one_line(p["category"].as_str().unwrap_or(""), usize::MAX).chars().count()).max().unwrap_or(0).clamp(8, 20);
    println!("  {:<8}  {:<width$}  PROMPT", "ID", "CATEGORY", width = width);
    for p in &prompts {
        let star = if p["favorite"].as_bool() == Some(true) { "*" } else { " " };
        let id = one_line(&p["id"].as_str().unwrap_or("").chars().take(8).collect::<String>(), usize::MAX);
        let cat = one_line(p["category"].as_str().unwrap_or(""), width);
        let blanks: Vec<&str> = p["blanks"].as_array().map(|b| b.iter().filter_map(Value::as_str).collect()).unwrap_or_default();
        let mut needs: Vec<&str> = blanks.clone();
        if p["uses_clipboard"].as_bool() == Some(true) {
            needs.push("clipboard");
        }
        let tail = if needs.is_empty() { String::new() } else { format!("  [{}]", one_line(&needs.join(", "), usize::MAX)) };
        println!("{} {:<8}  {:<width$}  {}{}", star, id, cat, one_line(p["title"].as_str().unwrap_or(""), 60), tail, width = width);
    }
    let matching = v["matching"].as_u64().unwrap_or(0) as usize;
    let shown = if matching > prompts.len() { format!("{} of ", prompts.len()) } else { String::new() };
    println!("\n{}{} prompt{}. * = favourite. [ ] = what to give when you use it.", shown, matching, if matching == 1 { "" } else { "s" });
    Ok(0)
}

fn one_reference(rest: &[String], cmd: &str) -> Result<String, CliError> {
    match rest.first() {
        Some(r) if !r.starts_with("--") => Ok(r.clone()),
        _ => err(format!("{} needs a prompt: its id, the start of its id, or words from its first line", cmd)),
    }
}

fn cmd_show(args: &[String]) -> Result<i32, CliError> {
    let a = split_json_flag(args);
    let reference = one_reference(&a.rest, "show")?;
    if a.rest.len() > 1 {
        return err(format!("show takes one prompt; put words with spaces in quotes (got {})", a.rest[1..].join(" ")));
    }
    let v = op_show(&open_library()?, &reference)?;
    if a.json {
        emit(&v)?;
    } else {
        print_prompt(&v);
    }
    Ok(0)
}

/// A prompt as `show` and `wait` print it.
fn print_prompt(v: &Value) {
    println!("id        {}", one_line(v["id"].as_str().unwrap_or(""), usize::MAX));
    println!("category  {}", one_line(v["category"].as_str().unwrap_or(""), usize::MAX));
    println!("context   {}", one_line(v["context"].as_str().unwrap_or(""), usize::MAX));
    let blanks = v["blanks"].as_array().cloned().unwrap_or_default();
    if blanks.is_empty() {
        println!("blanks    none");
    } else {
        for (n, b) in blanks.iter().enumerate() {
            let mut line = b["name"].as_str().unwrap_or("").to_string();
            if let Some(d) = b["default"].as_str() {
                line.push_str(&format!(" (default: {})", d));
            }
            let opts: Vec<&str> = b["options"].as_array().map(|o| o.iter().filter_map(Value::as_str).collect()).unwrap_or_default();
            if !opts.is_empty() {
                line.push_str(&format!(" (one of: {})", opts.join(", ")));
            }
            println!("{}{}", if n == 0 { "blanks    " } else { "          " }, one_line(&line, usize::MAX));
        }
    }
    if v["uses_clipboard"].as_bool() == Some(true) {
        println!("clipboard used: pipe text in or add --clipboard");
    }
    println!("\n{}", visible(v["text"].as_str().unwrap_or("")));
}

/// Whether text that is not blank is already waiting on stdin. It waits at most 200 ms and reads
/// only what has arrived, so stdin held open with nothing in it (an agent's or a script's) never
/// blocks --clipboard.
#[cfg(unix)]
fn text_waiting_on_stdin() -> bool {
    let mut fd = libc::pollfd { fd: 0, events: libc::POLLIN, revents: 0 };
    // SAFETY: one valid pollfd for this call's duration.
    if unsafe { libc::poll(&mut fd, 1, 200) } != 1 || fd.revents & libc::POLLIN == 0 {
        return false;
    }
    let mut buf = [0u8; 4096];
    // SAFETY: reads at most buf.len() bytes into buf; poll said this read will not block.
    let n = unsafe { libc::read(0, buf.as_mut_ptr().cast(), buf.len()) };
    n > 0 && !buf[..n as usize].iter().all(u8::is_ascii_whitespace)
}

/// The same on Windows: a pipe is peeked for up to 200 ms and only what has arrived is read; a file is
/// read once; a console or NUL has nothing waiting.
#[cfg(windows)]
fn text_waiting_on_stdin() -> bool {
    use std::time::{Duration, Instant};
    use windows_sys::Win32::Foundation::INVALID_HANDLE_VALUE;
    use windows_sys::Win32::Storage::FileSystem::{GetFileType, ReadFile, FILE_TYPE_DISK, FILE_TYPE_PIPE};
    use windows_sys::Win32::System::Console::{GetStdHandle, STD_INPUT_HANDLE};
    use windows_sys::Win32::System::Pipes::PeekNamedPipe;
    // SAFETY: every call gets the process's own stdin handle and pointers to locals that outlive it;
    // ReadFile is only called when PeekNamedPipe reported bytes waiting, or on a file, so it never blocks.
    unsafe {
        let h = GetStdHandle(STD_INPUT_HANDLE);
        if h.is_null() || h == INVALID_HANDLE_VALUE {
            return false;
        }
        match GetFileType(h) {
            FILE_TYPE_PIPE => {
                let end = Instant::now() + Duration::from_millis(200);
                loop {
                    let mut waiting: u32 = 0;
                    let ok = PeekNamedPipe(h, std::ptr::null_mut(), 0, std::ptr::null_mut(), &mut waiting, std::ptr::null_mut());
                    if ok == 0 || (waiting == 0 && Instant::now() >= end) {
                        return false;
                    }
                    if waiting > 0 {
                        break;
                    }
                    std::thread::sleep(Duration::from_millis(10));
                }
            }
            FILE_TYPE_DISK => {}
            _ => return false,
        }
        let mut buf = [0u8; 4096];
        let mut n: u32 = 0;
        if ReadFile(h, buf.as_mut_ptr(), buf.len() as u32, &mut n, std::ptr::null_mut()) == 0 {
            return false;
        }
        n > 0 && !buf[..n as usize].iter().all(u8::is_ascii_whitespace)
    }
}

#[cfg(not(any(unix, windows)))]
fn text_waiting_on_stdin() -> bool {
    false
}

/// The text without one final line break (`\n` or `\r\n`).
fn drop_final_line_break(mut t: String) -> String {
    if t.ends_with('\n') {
        t.pop();
        if t.ends_with('\r') {
            t.pop();
        }
    }
    t
}

/// The clipboard text for a prompt that needs it: piped text, or the system clipboard with
/// --clipboard, never both and never empty. Nothing is read when the prompt does not need it, so a
/// script whose stdin stays open does not hang.
fn pick_clipboard(
    needs: bool,
    from_clipboard: bool,
    piped: bool,
    read_piped: impl FnOnce() -> Result<String, CliError>,
    piped_waiting: impl FnOnce() -> bool,
    read_system: impl FnOnce() -> Result<String, CliError>,
) -> Result<Option<String>, CliError> {
    if !needs {
        return Ok(None);
    }
    if !from_clipboard {
        // One final line break is dropped, as a shell does with $(…): `echo text |` ends in one.
        return Ok(if piped { Some(drop_final_line_break(read_piped()?)).filter(|t| !t.is_empty()) } else { None });
    }
    if piped && piped_waiting() {
        return err("text was piped in and --clipboard was given: use one of them");
    }
    let t = read_system()?;
    if t.trim().is_empty() {
        return err("the clipboard is empty: copy the text first, or pipe it in");
    }
    if t.len() > MAX_INPUT {
        return err(format!("the clipboard holds more than {}", size(MAX_INPUT)));
    }
    // As in the app, a clipboard that looks like a secret is never put into a prompt.
    Ok(Some(if is_sensitive_clipboard(&t) { "[PROTECTED_SECRET]".to_string() } else { t }))
}

fn cmd_use(args: &[String]) -> Result<i32, CliError> {
    let a = split_json_flag(args);
    let reference = one_reference(&a.rest, "use")?;
    let mut values = HashMap::new();
    let mut from_clipboard = false;
    let mut clip_files: Vec<String> = Vec::new();
    let mut i = 1;
    while i < a.rest.len() {
        match a.rest[i].as_str() {
            "--set" => {
                let pair = take_value(&a.rest, &mut i, "--set")?;
                let (k, v) = pair.split_once('=').ok_or_else(|| CliError(format!("--set needs NAME=VALUE, got {}", pair)))?;
                if values.insert(k.trim().to_string(), v.to_string()).is_some() {
                    return err(format!("{} is given twice with --set; give it once", k.trim()));
                }
            }
            "--clip" => clip_files.push(take_value(&a.rest, &mut i, "--clip")?),
            "--clipboard" => from_clipboard = true,
            other => return err(format!("use does not take {}; put words with spaces in quotes", other)),
        }
        i += 1;
    }
    let db = open_library()?;
    // stdin is read only when the prompt needs it, so a script whose stdin stays open does not hang.
    let shown = op_show(&db, &reference)?;
    if clip_files.iter().filter(|f| *f == "-").count() > 1 {
        return err("standard input can be read only once");
    }
    // As with piped text, one final line break is dropped.
    let clips = clip_files.iter().map(|f| Ok(drop_final_line_break(read_text(Some(f), MAX_INPUT)?))).collect::<Result<Vec<_>, CliError>>()?;
    let text = shown["text"].as_str().unwrap_or("");
    let needs = if clips.is_empty() { uses_clipboard(text) } else { needs_text(text) };
    let piped = !clip_files.iter().any(|f| f == "-") && !io::stdin().is_terminal();
    let system_clipboard = || match arboard::Clipboard::new().and_then(|mut c| c.get_text()) {
        Err(arboard::Error::ContentNotAvailable) => Ok(String::new()),
        r => r.map_err(|e| CliError(format!("cannot read the clipboard: {}", e))),
    };
    let clipboard = pick_clipboard(needs, from_clipboard, piped, read_stdin, text_waiting_on_stdin, system_clipboard)?;
    let v = op_use(&db, &reference, &values, clipboard, &clips).map_err(|CliError(m)| {
        CliError(if m.starts_with(TOO_FEW_CLIPS) || m.starts_with(NO_SUCH_CLIP) { format!("{m}. Give each with --clip FILE, in order") } else { m })
    })?;
    if a.json {
        emit(&v)?;
    } else {
        let text = v["text"].as_str().unwrap_or("");
        let mut out = io::stdout().lock();
        out.write_all(text.as_bytes())?;
        if io::stdout().is_terminal() && !text.ends_with('\n') {
            writeln!(out)?;
        }
        out.flush()?;
    }
    // An empty value is used as given, but it may be a typo for keeping the default.
    for b in shown["blanks"].as_array().into_iter().flatten() {
        let (name, default) = (b["name"].as_str().unwrap_or(""), b["default"].as_str().unwrap_or(""));
        if !default.is_empty() && values.get(name).is_some_and(|v| v.is_empty()) {
            eprintln!("promptpro: note: {} is empty, in place of its default {}", one_line(name, usize::MAX), one_line(default, usize::MAX));
        }
    }
    for (key, verb) in [("files_not_read", "read"), ("files_not_written", "written")] {
        for f in v[key].as_array().into_iter().flatten().filter_map(Value::as_str) {
            eprintln!("promptpro: note: {} was not {}; the CLI touches no file", one_line(f, usize::MAX), verb);
        }
    }
    if v["contains_secret"].as_bool() == Some(true) {
        let kinds: Vec<&str> = v["secret_kinds"].as_array().into_iter().flatten().filter_map(Value::as_str).collect();
        eprintln!("promptpro: warning: the result looks like it contains a secret ({})", kinds.join(", "));
    }
    Ok(0)
}

/// What add and edit take: names and files in order, and their options.
#[derive(Debug, Default, PartialEq)]
struct WriteArgs {
    names: Vec<String>,
    category: Option<String>,
    favorite: bool,
    append: bool,
    if_category: Option<String>,
    context: Option<String>,
}

fn write_args(cmd: &str, rest: &[String], max_names: usize) -> Result<WriteArgs, CliError> {
    let mut w = WriteArgs::default();
    let mut i = 0;
    while i < rest.len() {
        match rest[i].as_str() {
            "--category" => w.category = Some(take_value(rest, &mut i, "--category")?),
            "--favorite" | "--favourite" if cmd == "add" => w.favorite = true,
            "--context" => w.context = Some(take_value(rest, &mut i, "--context")?),
            "--append" if cmd == "edit" => w.append = true,
            "--if-category" if cmd == "edit" => w.if_category = Some(take_value(rest, &mut i, "--if-category")?),
            other if other.starts_with("--") => return err(format!("{} does not take {}", cmd, other)),
            _ if w.names.len() == max_names => {
                return err(format!("{} does not take {}; put words with spaces in quotes", cmd, rest[i]));
            }
            other => w.names.push(other.to_string()),
        }
        i += 1;
    }
    Ok(w)
}

/// Notes on the error output about text just stored.
fn note_written(v: &Value) {
    if v["asks_before_use"].as_bool() == Some(true) {
        eprintln!("promptpro: note: this prompt uses files, presses Enter by itself or types its text; the app asks before it does so");
    }
    let kinds: Vec<&str> = v["secret_kinds"].as_array().into_iter().flatten().filter_map(Value::as_str).collect();
    if !kinds.is_empty() {
        eprintln!("promptpro: warning: the text looks like it contains a secret ({}), and the library is not encrypted", kinds.join(", "));
    }
}

fn cmd_add(args: &[String]) -> Result<i32, CliError> {
    let a = split_json_flag(args);
    let w = write_args("add", &a.rest, 1)?;
    let db = open_library_to_write()?;
    let v = op_add(&db, read_to_store(w.names.first().map(String::as_str))?, w.category.as_deref(), w.context.as_deref(), w.favorite)?;
    if a.json { emit(&v)? } else { println!("{}", v["id"].as_str().unwrap_or("")) }
    note_written(&v);
    Ok(0)
}

fn cmd_edit(args: &[String]) -> Result<i32, CliError> {
    let a = split_json_flag(args);
    let reference = one_reference(&a.rest, "edit")?;
    let w = write_args("edit", &a.rest[1..], 1)?;
    let db = open_library_to_write()?;
    // A wrong name is reported before text is waited for. The id still names the prompt after that wait.
    let id = find_prompt(&db.get_prompts()?, &reference)?.id.clone();
    // --category or --context alone leaves the text: stdin is not read, so a script's open stdin cannot hang it.
    let text = if w.names.is_empty() && (w.category.is_some() || w.context.is_some()) && !w.append { None } else { Some(read_to_store(w.names.first().map(String::as_str))?) };
    let wanted = w.if_category.clone().unwrap_or_default();
    let v = op_edit(&db, &id, Edit { text, append: w.append, category: w.category, context: w.context, if_category: w.if_category }, |_, _| Ok(()))?;
    if v["elsewhere"].as_bool() == Some(true) {
        if a.json {
            emit(&v)?;
        }
        eprintln!("promptpro: {}", not_there(&v, &wanted));
        return Ok(EXIT_ELSEWHERE);
    }
    let name = v["title"].as_str().unwrap_or("");
    if a.json {
        emit(&v)?;
    } else if v["changed"].as_bool() == Some(true) {
        println!("Changed: {}", one_line(name, 60));
    } else {
        println!("Nothing to change: {}", one_line(name, 60));
    }
    note_written(&v);
    Ok(0)
}

fn cmd_favorite(args: &[String]) -> Result<i32, CliError> {
    let a = split_json_flag(args);
    let reference = one_reference(&a.rest, "favorite")?;
    let on = match &a.rest[1..] {
        [] => true,
        [off] if off == "--off" => false,
        more => return err(format!("favorite does not take {}; put words with spaces in quotes", more.join(" "))),
    };
    let v = op_favorite(&open_library_to_write()?, &reference, on)?;
    if a.json {
        emit(&v)?;
    } else {
        println!("{}: {}", if on { "Favourite" } else { "Not a favourite" }, one_line(v["title"].as_str().unwrap_or(""), 60));
    }
    Ok(0)
}

fn cmd_delete(args: &[String]) -> Result<i32, CliError> {
    let a = split_json_flag(args);
    let reference = one_reference(&a.rest, "delete")?;
    if a.rest.len() > 1 {
        return err(format!("delete takes one prompt; put words with spaces in quotes (got {})", a.rest[1..].join(" ")));
    }
    let v = op_delete(&open_library_to_write()?, &reference)?;
    if a.json {
        emit(&v)?;
    } else {
        println!("Deleted: {}", one_line(v["title"].as_str().unwrap_or(""), 60));
        let id = one_line(&v["id"].as_str().unwrap_or("").chars().take(8).collect::<String>(), usize::MAX);
        println!("To bring it back within {} days: promptpro restore --deleted {}", KEEP_DELETED_DAYS, id);
    }
    Ok(0)
}

/// A version number as given on the command line.
fn version_number(given: &str) -> Result<i32, CliError> {
    match given.parse::<i32>() {
        Ok(n) if n > 0 => Ok(n),
        _ => err(format!("'{}' is not a version number; `promptpro history <prompt>` lists them", given)),
    }
}

fn find_version(versions: Vec<PromptVersion>, n: i32) -> Result<PromptVersion, CliError> {
    let kept: Vec<String> = versions.iter().map(|v| v.version_number.to_string()).collect();
    match versions.into_iter().find(|v| v.version_number == n) {
        Some(v) => Ok(v),
        None if kept.is_empty() => err("no earlier versions are kept for this prompt"),
        None => err(format!("version {} is not kept; this prompt has {}", n, kept.join(", "))),
    }
}

/// The prompts that can be restored; none in a library no version with Recently deleted has opened.
fn deleted_prompts(db: &Database) -> Result<Vec<DeletedPrompt>, CliError> {
    match db.list_deleted() {
        Err(e) if e.to_string().contains("no such table") => Ok(Vec::new()),
        other => Ok(other?),
    }
}

/// Deleted prompts as prompts, so that they are named the way the others are.
fn as_prompts(deleted: Vec<DeletedPrompt>) -> Vec<Prompt> {
    deleted
        .into_iter()
        .map(|d| Prompt {
            id: d.id,
            user_id: String::new(),
            text: d.text,
            category: d.category,
            context_id: String::new(),
            created_at: d.deleted_at,
            updated_at: d.deleted_at,
            is_favorite: d.is_favorite,
            last_used: None,
        })
        .collect()
}

fn local_time(at: chrono::DateTime<chrono::Utc>) -> String {
    at.with_timezone(&chrono::Local).format("%Y-%m-%d %H:%M").to_string()
}

fn first_line(text: &str) -> &str {
    text.lines().find(|l| !l.trim().is_empty()).unwrap_or("").trim()
}

fn cmd_history(args: &[String]) -> Result<i32, CliError> {
    let a = split_json_flag(args);
    if a.rest.first().is_some_and(|x| x == "--deleted") {
        if a.rest.len() > 1 {
            return err("history --deleted takes nothing else");
        }
        let deleted = deleted_prompts(&open_library()?)?;
        if a.json {
            emit(&json!({ "count": deleted.len(), "deleted": deleted }))?;
        } else if deleted.is_empty() {
            println!("No deleted prompts are kept.");
        } else {
            println!("{:<8}  {:<16}  PROMPT", "ID", "DELETED");
            for d in &deleted {
                println!("{:<8}  {}  {}", one_line(&d.id.chars().take(8).collect::<String>(), usize::MAX), local_time(d.deleted_at), one_line(first_line(&d.text), 60));
            }
            println!("\nEach is kept for {} days. To bring one back: promptpro restore --deleted <prompt>", KEEP_DELETED_DAYS);
        }
        return Ok(0);
    }
    let reference = one_reference(&a.rest, "history")?;
    let (show, diff) = match &a.rest[1..] {
        [] => (None, None),
        [o, n] if o == "--show" => (Some(version_number(n)?), None),
        [o, n] if o == "--diff" => (None, Some(version_number(n)?)),
        _ => return err("history takes one prompt, then --show N or --diff N; put words with spaces in quotes"),
    };
    let db = open_library()?;
    let prompts = db.get_prompts()?;
    let p = find_prompt(&prompts, &reference)?;
    let versions = db.get_prompt_versions(&p.id)?;
    let as_json = |v: &PromptVersion| json!({ "version": v.version_number, "saved": v.timestamp, "note": v.notes, "text": v.content });
    if let Some(n) = show {
        let v = find_version(versions, n)?;
        if a.json {
            emit(&as_json(&v))?;
        } else {
            println!("{}", visible(&v.content));
        }
    } else if let Some(n) = diff {
        let v = find_version(versions, n)?;
        let lines = compute_diff(&v.content, &p.text);
        let mark = |t: &DiffLineType| match t {
            DiffLineType::Added => "+",
            DiffLineType::Removed => "-",
            DiffLineType::Unchanged => " ",
        };
        if a.json {
            let lines: Vec<Value> = lines.iter().map(|l| json!({ "mark": mark(&l.line_type), "line": l.content })).collect();
            emit(&json!({ "id": p.id, "version": n, "lines": lines }))?;
        } else {
            for l in &lines {
                println!("{} {}", mark(&l.line_type), visible(&l.content));
            }
        }
    } else if a.json {
        emit(&json!({ "id": p.id, "title": title(p), "versions": versions.iter().map(as_json).collect::<Vec<_>>() }))?;
    } else if versions.is_empty() {
        println!("No earlier versions are kept for this prompt.");
    } else {
        println!("{:>7}  {:<16}  {:<24}  TEXT", "VERSION", "SAVED", "NOTE");
        for v in &versions {
            println!("{:>7}  {}  {:<24}  {}", v.version_number, local_time(v.timestamp), one_line(v.notes.as_deref().unwrap_or(""), 24), one_line(first_line(&v.content), 50));
        }
        println!("\nTo compare: promptpro history {0} --diff N. To bring one back: promptpro restore {0} N", one_line(&short_id(p), usize::MAX));
    }
    Ok(0)
}

fn cmd_restore(args: &[String]) -> Result<i32, CliError> {
    let a = split_json_flag(args);
    if a.rest.first().is_some_and(|x| x == "--deleted") {
        let reference = one_reference(&a.rest[1..], "restore --deleted")?;
        if a.rest.len() > 2 {
            return err("restore --deleted takes one prompt; put words with spaces in quotes");
        }
        let db = open_library_to_write()?;
        let kept = as_prompts(deleted_prompts(&db)?);
        let p = find_prompt(&kept, &reference).map_err(|CliError(m)| {
            CliError(m.replace("no prompt matches", "no deleted prompt matches").replace(LIST_HINT, "Run `promptpro history --deleted` to see them."))
        })?;
        db.restore_deleted(&p.id)?;
        if a.json {
            emit(&json!({ "id": p.id, "title": title(p), "restored": true }))?;
        } else {
            println!("Restored: {}", one_line(&title(p), 60));
        }
        return Ok(0);
    }
    let reference = one_reference(&a.rest, "restore")?;
    let n = match &a.rest[1..] {
        [n] => version_number(n)?,
        [] => return err("restore needs a version number; `promptpro history <prompt>` lists them"),
        _ => return err("restore takes one prompt and one version number; put words with spaces in quotes"),
    };
    let v = op_restore(&open_library_to_write()?, &reference, n, |_, _| Ok(()))?;
    if a.json {
        emit(&v)?;
    } else if v["changed"].as_bool() == Some(true) {
        println!("Restored version {}: {}", n, one_line(v["title"].as_str().unwrap_or(""), 60));
    } else {
        println!("Version {} is already the prompt's text.", n);
    }
    note_written(&v);
    Ok(0)
}

/// The one file name a command may take, and whether `flag` was given.
fn file_and_flag(cmd: &str, rest: &[String], flag: &str) -> Result<(Option<String>, bool), CliError> {
    let (flags, names): (Vec<&String>, Vec<&String>) = rest.iter().partition(|a| a.starts_with("--"));
    if let Some(other) = flags.iter().find(|f| **f != flag) {
        return err(format!("{} does not take {}", cmd, other));
    }
    if names.len() > 1 {
        return err(format!("{} takes one file, or -", cmd));
    }
    Ok((names.first().map(|n| n.to_string()), !flags.is_empty()))
}

fn count_of(n: usize, what: &str) -> String {
    format!("{} {}{}", n, what, if n == 1 { "" } else { "s" })
}

/// Writes `text` to `path`, readable by the user alone, as the library is. The file appears whole or
/// not at all, so a failed export never costs the previous one.
fn write_private(path: &std::path::Path, text: &str, replace: bool) -> Result<(), CliError> {
    let cannot = |e: io::Error| CliError(format!("cannot write {}: {}", path.display(), e));
    let exists = std::fs::symlink_metadata(path).is_ok();
    if exists && !replace {
        return err(format!("{} already exists; --force replaces it", path.display()));
    }
    // A link keeps pointing where it did: the file it names is the one replaced.
    let target = if exists { path.canonicalize().map_err(cannot)? } else { path.to_path_buf() };
    if exists && library_path()?.canonicalize().is_ok_and(|library| library == target) {
        return err("that file is the library itself; choose another name");
    }
    if exists && !target.is_file() {
        return err(format!("{} is not a file", path.display()));
    }
    let mut name = target.file_name().ok_or_else(|| CliError(format!("{} is not a file name", path.display())))?.to_os_string();
    name.push(format!(".{}.part", std::process::id()));
    let part = target.with_file_name(name);
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    let mut file = options.open(&part).map_err(cannot)?;
    let done = file.write_all(text.as_bytes()).and_then(|_| file.sync_all());
    drop(file);
    done.and_then(|_| std::fs::rename(&part, &target)).map_err(|e| {
        let _ = std::fs::remove_file(&part);
        cannot(e)
    })
}

fn cmd_export(args: &[String]) -> Result<i32, CliError> {
    let a = split_json_flag(args);
    let (file, force) = file_and_flag("export", &a.rest, "--force")?;
    let data = transfer::export(&open_library()?).map_err(CliError)?;
    let Some(file) = file.filter(|f| f != "-") else {
        emit(&serde_json::to_value(&data)?)?;
        return Ok(0);
    };
    write_private(std::path::Path::new(&file), &serde_json::to_string_pretty(&data)?, force)?;
    if a.json {
        emit(&json!({ "file": file, "prompts": data.prompts.len(), "contexts": data.contexts.len() }))?;
    } else {
        println!("Exported {} and {} to {}", count_of(data.prompts.len(), "prompt"), count_of(data.contexts.len(), "context"), file);
    }
    Ok(0)
}

fn cmd_import(args: &[String]) -> Result<i32, CliError> {
    let a = split_json_flag(args);
    let (file, dry_run) = file_and_flag("import", &a.rest, "--dry-run")?;
    let db = open_library_to_write()?;
    let text = read_text(file.as_deref(), MAX_EXPORT)?;
    let (report, changes) = transfer::import_changes(&db, &text, dry_run).map_err(CliError)?;
    if a.json {
        let changes: Vec<Value> = changes
            .iter()
            .map(|c| json!({ "id": c.id, "title": c.label, "change": if c.outcome == Upsert::Added { "added" } else { "updated" } }))
            .collect();
        emit(&json!({
            "dry_run": dry_run,
            "added": report.added,
            "updated": report.updated,
            "unchanged": report.unchanged,
            "contexts_added": report.contexts_added,
            "needs_permission": report.needs_permission,
            "hidden_characters": report.hidden,
            "changes": changes,
        }))?;
        return Ok(0);
    }
    let (add, update) = if dry_run { ("Would add", "Would update") } else { ("Added", "Updated") };
    for c in &changes {
        println!("{:<12}  {}  {}", if c.outcome == Upsert::Added { add } else { update }, one_line(&c.id.chars().take(8).collect::<String>(), usize::MAX), one_line(&c.label, usize::MAX));
    }
    if report.contexts_added > 0 {
        println!("{:<12}  {}", add, count_of(report.contexts_added, "context"));
    }
    if changes.is_empty() && report.contexts_added == 0 {
        println!("Nothing to change: {} already up to date.", count_of(report.unchanged, "prompt"));
    } else if report.unchanged > 0 {
        println!("{:<12}  {}", "Left alone", count_of(report.unchanged, "prompt"));
    }
    if report.needs_permission > 0 {
        eprintln!("promptpro: note: {} files or press Enter by themselves; the app asks before the first use", if report.needs_permission == 1 { "1 of these prompts may use".into() } else { format!("{} of these prompts may use", report.needs_permission) });
    }
    if !report.hidden.is_empty() {
        eprintln!("promptpro: warning: hidden characters in: {}", one_line(&report.hidden.join("; "), usize::MAX));
    }
    Ok(0)
}

/// The inputs in one text: the parts between lines of `---`, or else one on each line that is not blank.
fn several_inputs(from: &str, text: &str) -> Result<Vec<(String, String)>, CliError> {
    let text = text.trim_start_matches('\u{feff}');
    let from = if from == "-" { "standard input" } else { from };
    let mut found = Vec::new();
    if text.lines().any(|l| l.trim_end() == "---") {
        let mut parts = vec![String::new()];
        for l in text.lines() {
            match parts.last_mut() {
                Some(part) if l.trim_end() != "---" => *part += &format!("{}\n", l),
                _ => parts.push(String::new()),
            }
        }
        for (n, part) in parts.iter().enumerate() {
            if part.trim().is_empty() {
                return err(format!("nothing was sent: input {} in {} is empty", n + 1, from));
            }
            found.push((format!("{}, input {}", from, n + 1), part.trim_end().to_string()));
        }
    } else {
        found.extend(text.lines().enumerate().filter(|(_, l)| !l.trim().is_empty()).map(|(n, l)| (format!("{}, line {}", from, n + 1), l.to_string())));
    }
    if found.is_empty() {
        return err(format!("{} holds no input", from));
    }
    Ok(found)
}

fn cmd_compare(args: &[String]) -> Result<i32, CliError> {
    let a = split_json_flag(args);
    let (mut names, mut files, mut values) = (Vec::new(), Vec::new(), HashMap::new());
    let (mut model, mut url, mut version) = (None, None, None);
    let (mut save, mut allow_remote, mut yes) = (false, false, false);
    let mut i = 0;
    while i < a.rest.len() {
        match a.rest[i].as_str() {
            "--save" => save = true,
            "--allow-remote" => allow_remote = true,
            "--yes" => yes = true,
            "--url" => url = Some(take_value(&a.rest, &mut i, "--url")?),
            "--model" => model = Some(take_value(&a.rest, &mut i, "--model")?),
            "--version" => version = Some(version_number(&take_value(&a.rest, &mut i, "--version")?)?),
            "--input" => files.push((take_value(&a.rest, &mut i, "--input")?, false)),
            "--inputs" => files.push((take_value(&a.rest, &mut i, "--inputs")?, true)),
            "--set" => {
                let pair = take_value(&a.rest, &mut i, "--set")?;
                let (k, v) = pair.split_once('=').ok_or_else(|| CliError(format!("--set needs NAME=VALUE, got {}", pair)))?;
                values.insert(k.trim().to_string(), v.to_string());
            }
            other if other.starts_with("--") => return err(format!("compare does not take {}", other)),
            _ => names.push(a.rest[i].clone()),
        }
        i += 1;
    }
    let model = model.ok_or_else(|| CliError("compare needs --model, for example --model ollama:NAME; `promptpro help` lists what it takes".into()))?;
    let mut model = compare::Model::parse(&model, url.as_deref(), std::env::var("OLLAMA_HOST").ok().as_deref()).map_err(CliError)?;

    let db = open_library()?;
    let prompts = db.get_prompts()?;
    let (first, second, second_name) = match (names.as_slice(), version) {
        ([p], Some(n)) => {
            let now = find_prompt(&prompts, p)?;
            let mut then = now.clone();
            then.text = find_version(db.get_prompt_versions(&now.id)?, n)?.content;
            (now.clone(), then, Some(format!("version {}", n)))
        }
        ([p, q], None) => (find_prompt(&prompts, p)?.clone(), find_prompt(&prompts, q)?.clone(), None),
        ([_, _], Some(_)) => return err("give either a second prompt or --version, not both"),
        ([_], None) => return err("compare needs a second prompt, or --version N for an earlier version of this one"),
        _ => return err("compare takes two prompts; put words with spaces in quotes"),
    };
    let name = |p: &Prompt| truncate(&comparison::printable(&title(p)), 60);
    let labels = [name(&first), second_name.map(|v| format!("{} ({})", name(&second), v)).unwrap_or_else(|| name(&second))];

    let mut inputs: Vec<(String, Option<String>)> = Vec::new();
    let piped = files.iter().filter(|(f, _)| f == "-").count();
    if piped > 1 {
        return err("standard input can be read only once");
    }
    for (f, many) in &files {
        let text = read_text(Some(f), MAX_INPUT)?;
        for (input_name, text) in if *many { several_inputs(f, &text)? } else { vec![(f.clone(), text)] } {
            // The same input twice would count one opinion twice.
            if let Some((same, _)) = inputs.iter().find(|(_, t)| t.as_deref().map(str::trim) == Some(text.trim())) {
                return err(format!("{} holds the same text as {}; give each input once", input_name, same));
            }
            inputs.push((input_name, Some(text)));
        }
    }
    let uses_input = |p: &Prompt| uses_clipboard(&p.text);
    if inputs.is_empty() {
        inputs.push(("no input".into(), None));
    } else if !uses_input(&first) && !uses_input(&second) {
        return err("neither prompt uses the clipboard, so --input would change nothing");
    }

    // Everything is filled in and checked before the first request, so nothing is sent if any of it may not be.
    let mut texts: Vec<[String; 2]> = Vec::new();
    for (input_name, input) in &inputs {
        let mut both: Vec<String> = Vec::new();
        for p in [&first, &second] {
            let has: Vec<String> = blanks(&p.text).into_iter().map(|s| s.name).collect();
            let its: HashMap<String, String> = values.iter().filter(|(k, _)| has.contains(k)).map(|(k, v)| (k.clone(), v.clone())).collect();
            let v = match fill(&db, p, &its, input.clone(), &[]) {
                Err(CliError(m)) if m.contains("uses the clipboard") || input.is_none() && m.starts_with(TOO_FEW_CLIPS) => return err(format!("{} uses the clipboard; give each input with --input FILE, or many with --inputs FILE", name(p))),
                other => other?,
            };
            let kinds: Vec<&str> = v["secret_kinds"].as_array().into_iter().flatten().filter_map(Value::as_str).collect();
            if !kinds.is_empty() {
                return err(format!("nothing was sent: the text for {} looks like it holds a secret ({})", input_name, kinds.join(", ")));
            }
            both.push(v["text"].as_str().unwrap_or("").to_string());
        }
        let both: [String; 2] = both.try_into().unwrap_or_default();
        if both[0] == both[1] {
            return err(format!("both prompts come out the same for {}, so there is nothing to compare", input_name));
        }
        texts.push(both);
    }
    for k in values.keys() {
        if ![&first, &second].iter().any(|p| blanks(&p.text).iter().any(|s| s.name == *k)) {
            return err(format!("neither prompt has a blank named {}", k));
        }
    }
    // Piped inputs use up standard input, so the questions go to the terminal itself.
    let mut person: Option<Box<dyn io::BufRead>> = if io::stdin().is_terminal() {
        Some(Box::new(io::BufReader::new(io::stdin())))
    } else if piped > 0 && io::stderr().is_terminal() {
        let terminal = if cfg!(windows) { "CONIN$" } else { "/dev/tty" };
        std::fs::File::open(terminal).ok().map(|f| Box::new(io::BufReader::new(f)) as _)
    } else {
        None
    };
    if !a.json && !save && person.is_none() {
        return err("compare asks you to pick, so it needs a terminal; --save keeps the answers for the app, and --json prints them");
    }

    let key_from = model.unlock(keys::find, |name| std::env::var(name).ok()).map_err(|e| CliError(format!("nothing was sent: {}", e)))?;
    model.check(allow_remote).map_err(CliError)?;
    if let compare::Model::Program(_) = &model {
        eprintln!("promptpro: {} gets the text; what it does with it is up to that program", model.label());
    }
    let keep = if save { Some(open_library_to_write()?) } else { None }; // a library that cannot be written is found out before the wait
    if !a.json && inputs.len() < comparison::FEWEST_INPUTS {
        eprintln!("promptpro: note: with fewer than {} inputs no result can be told from chance", comparison::FEWEST_INPUTS);
    }
    if let (Some((called, host)), false) = (model.paid(), yes) {
        let ask = format!(
            "This sends {} requests with your prompts and inputs to {} ({}), with {}. {} may charge you for them, and its own terms say what it does with the text.",
            2 * inputs.len(), called, host, key_from.unwrap_or_default(), called
        );
        let Some(person) = person.as_mut() else {
            return err(format!("nothing was sent. {} Add --yes to agree", ask));
        };
        eprint!("{}\nGo on? [y/N] ", ask);
        let mut line = String::new();
        person.read_line(&mut line)?;
        if !["y", "yes"].contains(&line.trim().to_lowercase().as_str()) {
            eprintln!("promptpro: nothing was sent");
            return Ok(2);
        }
    }
    let mut pairs = Vec::new();
    for (n, ((input_name, _), both)) in inputs.iter().zip(&texts).enumerate() {
        eprintln!("promptpro: {} is answering input {} of {}…", model.label(), n + 1, inputs.len());
        // Which prompt goes first, and whose answer is on top, are each left to chance.
        let mut answers = [String::new(), String::new()];
        let start = usize::from(rand::random::<bool>());
        for which in [start, 1 - start] {
            answers[which] = model.answer(&both[which]).map_err(CliError)?;
        }
        pairs.push(compare::Pair { input: input_name.clone(), answers, swapped: rand::random() });
    }
    let mut saved = None;
    if let Some(db) = keep {
        let side = |title: &String, p: &Prompt| comparison::Side { title: title.clone(), text: p.text.clone() };
        let file = |path: &str| std::path::Path::new(path).file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| path.to_string());
        saved = Some(db.add_comparison(&comparison::Comparison {
            model: model.label(),
            sides: [side(&labels[0], &first), side(&labels[1], &second)],
            rounds: pairs.iter().map(|p| comparison::Round { input: file(&p.input), answers: p.answers.clone(), swapped: p.swapped, pick: None }).collect(),
        })?);
    }
    if a.json {
        let results: Vec<Value> = pairs.iter().map(|p| json!({ "input": p.input, "a": p.answers[0], "b": p.answers[1] })).collect();
        emit(&json!({ "model": model.label(), "a": { "id": first.id, "title": labels[0] }, "b": { "id": second.id, "title": labels[1] }, "results": results, "saved": saved }))?;
        return Ok(0);
    }
    if saved.is_some() {
        println!("Saved. Pick the better answers in the app, on the A/B testing page.");
        return Ok(0);
    }
    let Some(mut person) = person else { return err("compare asks you to pick, so it needs a terminal") };
    match compare::ask(&pairs, &mut person, &mut io::stdout().lock())? {
        Some(picks) => println!("\n{}", comparison::verdict(&picks, &labels[0], &labels[1])),
        None => println!("\nStopped before the last input, so there is no result."),
    }
    Ok(0)
}

/// `key set|remove NAME` and `key list`. No key is ever printed, and none is taken as an argument, where
/// other programs and the shell's history could see it.
fn cmd_key(args: &[String]) -> Result<i32, CliError> {
    let a = split_json_flag(args);
    let words: Vec<&str> = a.rest.iter().map(String::as_str).collect();
    let name = |given: &str| -> Result<String, CliError> {
        if compare::SERVICES.iter().any(|s| s.kind == given) {
            return Ok(given.to_string());
        }
        // A server of one's own is named by its address, and its key goes to that address only.
        if !given.contains(['.', ':', '/']) {
            return err(format!("{} is not a service compare knows; for your own server give its address, for example https://models.example.com", comparison::printable(given)));
        }
        let url = compare::address("the address", given, "80", true).map_err(CliError)?;
        if !url.starts_with("https://") && !compare::is_this_computer(&url) {
            return err("a key is only sent to another computer encrypted, so give its address with https://");
        }
        Ok(compare::place(&url).to_string())
    };
    match words.as_slice() {
        ["set", given] => {
            let name = name(given)?;
            let key = if io::stdin().is_terminal() {
                rpassword::prompt_password(format!("Key for {} (not shown as you type): ", name))?
            } else {
                read_stdin()?
            };
            keys::save(&name, &key).map_err(CliError)?;
            if a.json {
                emit(&json!({ "saved": name }))?;
            } else {
                println!("Saved the key for {} in the system keychain.", name);
            }
        }
        ["remove", given] => {
            let name = name(given)?;
            if !keys::remove(&name).map_err(CliError)? {
                return err(format!("there is no saved key for {}", name));
            }
            if a.json {
                emit(&json!({ "removed": name }))?;
            } else {
                println!("Removed the key for {} from the system keychain.", name);
            }
        }
        ["list"] => {
            let mut rows = Vec::new();
            let mut trouble = None;
            for s in &compare::SERVICES {
                let saved = keys::find(s.kind).unwrap_or_else(|e| { trouble = Some(e); None }).is_some();
                let from = if saved { Some("keychain") } else { std::env::var(s.variable).ok().filter(|v| !v.trim().is_empty()).map(|_| s.variable) };
                rows.push((s, from));
            }
            if let Some(why) = trouble {
                eprintln!("promptpro: warning: {}", why);
            }
            if a.json {
                emit(&json!({ "keys": rows.iter().map(|(s, from)| json!({ "service": s.kind, "from": from })).collect::<Vec<_>>() }))?;
            } else {
                for (s, from) in rows {
                    println!("{:<12} {}", s.kind, from.unwrap_or("-"));
                }
            }
        }
        _ => return err("key takes: set NAME, remove NAME, or list. The key itself is asked for, never given as an argument"),
    }
    Ok(0)
}

fn cmd_completion(args: &[String]) -> Result<i32, CliError> {
    let script = match args {
        [shell] => completion::script(shell),
        _ => None,
    };
    match script {
        Some(s) => {
            print!("{}", s);
            Ok(0)
        }
        None => err(format!("completion takes one shell: {}", completion::SHELLS.join(", "))),
    }
}

/// What a shell asks when Tab is pressed: `__complete zsh|fish WORD...` up to the cursor, or
/// `__complete bash POINT LINE`. Whatever goes wrong, it offers nothing and says nothing.
fn cmd_complete(args: &[String]) -> i32 {
    let (words, bash) = match args {
        [shell, point, line] if shell == "bash" => {
            let upto = point.parse().ok().and_then(|p: usize| line.get(..p)).unwrap_or(line);
            let line = completion::bash_line(upto);
            (line.words[1..].to_vec(), Some(line))
        }
        [_, words @ ..] => (words.to_vec(), None),
        [] => return 0,
    };
    let Ok(Some(offers)) = offers(&words) else { return if wants_file(&words) { completion::FILES } else { 0 } };
    match bash {
        Some(line) => {
            let values: Vec<String> = offers.into_iter().map(|(value, _)| value).collect();
            completion::bash_reply(&line, &values).iter().for_each(|r| println!("{}", r));
        }
        None => offers.iter().for_each(|(value, about)| println!("{}\t{}", value, about)),
    }
    0
}

/// The arguments that are not options or their values, after the command.
fn positionals(args: &[String]) -> Vec<&String> {
    let mut found = Vec::new();
    let mut rest = args.iter();
    while let Some(a) = rest.next() {
        if ["--category", "--if-category", "--context", "--library", "--sort", "--limit", "--take", "--timeout", "--note", "--description", "--search", "--set", "--show", "--diff", "--model", "--url", "--input", "--inputs", "--version", "--clip"].contains(&a.as_str()) {
            rest.next();
        } else if !a.starts_with("--") {
            found.push(a);
        }
    }
    found
}

fn wants_file(words: &[String]) -> bool {
    let [cmd, before @ .., now] = words else { return false };
    let given = positionals(before).len();
    if cmd == "compare" && before.last().is_some_and(|p| p == "--input" || p == "--inputs") {
        return true;
    }
    if cmd == "use" && before.last().is_some_and(|p| p == "--clip") {
        return true;
    }
    let value_next = before.last().is_some_and(|p| ["--category", "--if-category", "--context", "--search", "--note"].contains(&p.as_str()));
    !now.starts_with("--") && !value_next && (given == 0 && ["add", "inspect", "export", "import"].contains(&cmd.as_str()) || given == 1 && (cmd == "edit" || cmd == "pin" && before[0] == "add"))
}

/// Text that can be shown in a terminal as it is: no control or hidden characters.
fn printable(text: &str) -> bool {
    !text.chars().any(char::is_control) && promptpro_lib::hidden::find(text).is_empty()
}

/// A text's first line, for Tab to show beside a number or an id.
fn shown_label(text: &str) -> String {
    transfer::menu_label(text).chars().filter(|c| !c.is_control()).collect()
}

/// Each prompt by its first line, or by its id where the first line would not name it: another prompt
/// has the same one, or it is long, starts like an option or cannot be shown as it is.
fn prompt_offers(mut prompts: Vec<Prompt>) -> Vec<(String, String)> {
    prompts.sort_by_key(|p| !p.is_favorite); // keeps the list's order otherwise
    let titles: Vec<String> = prompts.iter().map(|p| title(p).to_lowercase()).collect();
    let ids: Vec<String> = prompts.iter().map(|p| p.id.to_lowercase()).collect();
    let mut uses: HashMap<&str, usize> = HashMap::new();
    titles.iter().for_each(|t| *uses.entry(t).or_default() += 1);
    let id_starts = |start: &str| ids.iter().filter(|id| id.starts_with(start)).count();
    prompts
        .iter()
        .zip(&titles)
        .map(|(p, lower)| {
            let name = title(p);
            let about = if printable(&p.category) { p.category.clone() } else { String::new() };
            if uses[lower.as_str()] == 1 && !name.is_empty() && !name.starts_with('-') && name.chars().count() <= 100 && printable(&name) && id_starts(lower) == 0 {
                return (name, about);
            }
            let label: String = transfer::menu_label(&promptpro_lib::hidden::strip(&p.text)).chars().filter(|c| !c.is_control()).collect();
            let short = short_id(p);
            (if id_starts(&short.to_lowercase()) == 1 { short } else { p.id.clone() }, label)
        })
        .collect()
}

/// What fits at the last of `words`, each with a few words about it; None when a file name does.
fn offers(words: &[String]) -> Result<Option<Vec<(String, String)>>, CliError> {
    let [before @ .., now] = words else { return Ok(Some(Vec::new())) };
    let Some((cmd, args)) = before.split_first() else {
        let about = |c: &str| {
            let said = command_usage(c).split("\n\n").nth(1).unwrap_or("").replace('\n', " ");
            said.split(". ").next().unwrap_or("").trim_end_matches('.').to_string()
        };
        return Ok(Some(HELP_COMMANDS.iter().map(|c| (c.to_string(), about(c))).collect()));
    };
    if wants_file(words) {
        return Ok(None);
    }
    let cmd = cmd.as_str();
    let given = positionals(args);
    let bare = |values: Vec<String>| Some(values.into_iter().filter(|v| printable(v)).map(|v| (v, String::new())).collect());
    let versions = |reference: &str| -> Result<Vec<(String, String)>, CliError> {
        let db = open_library()?;
        let prompts = db.get_prompts()?;
        let kept = db.get_prompt_versions(&find_prompt(&prompts, reference)?.id)?;
        Ok(kept.iter().map(|v| (v.version_number.to_string(), format!("{}  {}", local_time(v.timestamp), shown_label(&v.content)))).collect())
    };
    let categories = || -> Result<Vec<String>, CliError> {
        let mut names: Vec<String> = open_library()?.get_prompts()?.into_iter().map(|p| p.category).collect();
        names.sort();
        names.dedup();
        Ok(names)
    };
    let names = |all: Vec<(String, String)>| all.into_iter().map(|(_, name)| name).collect::<Vec<_>>();
    match (cmd, args.last().map(String::as_str)) {
        ("list" | "add" | "edit" | "wait" | "inbox", Some("--category")) | ("edit", Some("--if-category")) | ("wait", Some("--take")) => {
            return Ok(bare(categories()?));
        }
        ("list" | "add" | "edit" | "wait", Some("--context")) => return Ok(bare(names(organize::contexts(&open_library()?)?))),
        ("list", Some("--library")) => return Ok(bare(names(organize::libraries(&open_library()?)?))),
        ("list", Some("--sort")) => return Ok(bare(SORTS.map(String::from).to_vec())),
        ("list" | "inbox", Some("--limit")) | ("checkpoint", Some("--note")) | ("wait", Some("--timeout")) | ("library", Some("--description")) => return Ok(Some(Vec::new())),
        ("list", Some("--search")) => return Ok(Some(Vec::new())),
        ("compare", Some("--model")) => return Ok(bare(compare::kinds().chain(["api", "program"]).chain(compare::SERVICES.iter().map(|s| s.kind)).map(|k| format!("{}:", k)).collect())),
        ("history", Some("--show" | "--diff")) | ("compare", Some("--version")) => return Ok(Some(given.first().map(|p| versions(p)).transpose()?.unwrap_or_default())),
        ("use" | "compare", Some("--set")) => {
            let Some(reference) = given.first() else { return Ok(Some(Vec::new())) };
            let prompts = open_library()?.get_prompts()?;
            let specs = blanks(&find_prompt(&prompts, reference)?.text);
            if let Some((name, _)) = now.split_once('=') {
                let choices = specs.iter().find(|s| s.name == name).map(|s| s.options.clone()).unwrap_or_default();
                return Ok(bare(choices.iter().map(|o| format!("{}={}", name, o)).collect()));
            }
            let set: Vec<&str> = args.windows(2).filter(|w| w[0] == "--set").filter_map(|w| Some(w[1].split_once('=')?.0)).collect();
            return Ok(bare(specs.iter().filter(|s| !set.contains(&s.name.as_str())).map(|s| format!("{}=", s.name)).collect()));
        }
        _ => {}
    }
    if !now.starts_with('-') {
        let names_a_prompt = ["show", "use", "edit", "favorite", "favourite", "delete", "history", "restore", "checkpoint"].contains(&cmd);
        let deleted = args.iter().any(|a| a == "--deleted");
        if cmd == "restore" && deleted && given.is_empty() {
            return Ok(Some(prompt_offers(as_prompts(deleted_prompts(&open_library()?)?))));
        }
        if names_a_prompt && given.is_empty() && !deleted || cmd == "compare" && given.len() < 2 && !args.iter().any(|a| a == "--version") {
            return Ok(Some(prompt_offers(open_library()?.get_prompts()?)));
        }
        if cmd == "restore" && given.len() == 1 && !deleted {
            return Ok(Some(versions(given[0])?));
        }
        let verb = given.first().map(|v| v.as_str());
        match (cmd, verb, given.len()) {
            ("category", None, _) => return Ok(bare(["list", "rename"].map(String::from).to_vec())),
            ("context", None, _) => return Ok(bare(["list", "create", "rename", "delete"].map(String::from).to_vec())),
            ("library", None, _) => return Ok(bare(["list", "create", "add", "remove"].map(String::from).to_vec())),
            ("pin", None, _) => return Ok(bare(["list", "add", "remove"].map(String::from).to_vec())),
            ("inbox", None, _) => return Ok(bare(["list", "show", "save", "delete", "restore"].map(String::from).to_vec())),
            ("pin", Some("remove"), 1) => {
                let pins = open_library()?.get_pins()?;
                return Ok(Some(pins.iter().enumerate().map(|(n, t)| (n.to_string(), shown_label(t))).collect()));
            }
            ("inbox", Some(verb @ ("show" | "save" | "delete" | "restore")), 1) => {
                let items = keep::items(&open_library()?, verb == "restore")?;
                return Ok(Some(items.iter().map(|i| (i.id.chars().take(8).collect(), shown_label(&i.text))).filter(|(id, _): &(String, String)| printable(id)).collect()));
            }
            ("category", Some("rename"), 1 | 2) => return Ok(bare(categories()?)),
            ("context", Some("rename" | "delete"), 1) => return Ok(bare(names(organize::contexts(&open_library()?)?))),
            ("library", Some("add" | "remove"), 1) => return Ok(bare(names(organize::libraries(&open_library()?)?))),
            ("library", Some("add"), 2) => return Ok(Some(prompt_offers(open_library()?.get_prompts()?))),
            ("library", Some("remove"), 2) => {
                let db = open_library()?;
                let (id, _) = organize::named(organize::libraries(&db)?, "library", given[1])?;
                return Ok(Some(prompt_offers(db.get_library_prompts(&id)?)));
            }
            _ => {}
        }
        if cmd == "key" && given.is_empty() {
            return Ok(bare(["set", "remove", "list"].map(String::from).to_vec()));
        }
        if cmd == "key" && given.len() == 1 && given[0] != "list" {
            return Ok(bare(compare::SERVICES.iter().map(|s| s.kind.to_string()).collect()));
        }
        if cmd == "completion" && given.is_empty() {
            return Ok(bare(completion::SHELLS.map(String::from).to_vec()));
        }
    }
    // The options are read from the command's own usage, so there is no second list to keep.
    let mut flags: Vec<String> = Vec::new();
    // A long synopsis goes on in lines that start with an option in brackets.
    let mut its = false;
    for line in USAGE.lines() {
        its = line.starts_with(&format!("  {} ", cmd)) || its && line.starts_with("          [");
        if !its {
            continue;
        }
        let synopsis = line.trim().split("  ").next().unwrap_or("");
        flags.extend(synopsis.split(|c: char| !c.is_ascii_lowercase() && c != '-').filter(|w| w.starts_with("--")).map(String::from));
    }
    if HELP_COMMANDS.contains(&cmd) && !["mcp", "completion"].contains(&cmd) {
        flags.push("--json".into());
    }
    flags.retain(|f| f == "--set" || f == "--input" || f == "--clip" || !args.contains(f));
    Ok(bare(flags))
}

fn cmd_inspect(args: &[String]) -> Result<i32, CliError> {
    let a = split_json_flag(args);
    if a.rest.len() > 1 {
        return err("inspect takes one file, or - for stdin");
    }
    let text = match a.rest.first().map(String::as_str) {
        None if io::stdin().is_terminal() => return err("inspect needs text: name a file, or pipe text in"),
        None | Some("-") => read_stdin()?,
        Some(path) => {
            let f = std::fs::File::open(path).map_err(|e| CliError(format!("cannot read {}: {}", path, e)))?;
            read_limited(f, path)?
        }
    };
    let v = op_inspect(&text);
    let found = v["secrets_found"].as_bool() == Some(true);
    if a.json {
        emit(&v)?;
    } else if found {
        for f in v["findings"].as_array().into_iter().flatten() {
            let at = f["line"].as_u64().map(|l| format!(" on line {}", l)).unwrap_or_default();
            println!("Looks like a secret: {}{}", f["kind"].as_str().unwrap_or(""), at);
        }
    } else {
        println!("No secrets found.");
    }
    Ok(if found { EXIT_FINDINGS } else { 0 })
}

// ---------- MCP ----------

const MCP_VERSIONS: [&str; 3] = ["2025-06-18", "2025-03-26", "2024-11-05"];

/// One run of the MCP server.
#[derive(Default)]
struct Session {
    /// Started with --allow-write: the tools that change the library are offered.
    allow_write: bool,
    /// The text this run last gave each prompt, by id.
    wrote: HashMap<String, String>,
    /// The calls of wait_for_prompt that still wait, by request id.
    waits: Vec<(Value, wait::Waiting)>,
}

/// How many calls of wait_for_prompt may wait at once.
const MAX_WAITS: usize = 32;

impl Session {
    fn add(&mut self, db: &Database, text: String, category: Option<&str>) -> Result<Value, CliError> {
        let stored = checked_text(text.clone())?;
        let added = op_add(db, text, category, None, false)?;
        self.wrote.insert(added["id"].as_str().unwrap_or("").to_string(), stored);
        Ok(added)
    }

    /// Edits a prompt. A text this run did not write is first saved as a version of its own: the
    /// automatic history keeps a limited number, which repeated edits would use up. Text that is only
    /// added to is still in the prompt, so it is saved when a later edit replaces it.
    fn edit(&mut self, db: &Database, reference: &str, edit: Edit) -> Result<Value, CliError> {
        if edit.text.is_none() && edit.category.is_none() {
            return err("give the new text or category, or text to append");
        }
        let (append, wanted) = (edit.append, edit.if_category.clone().unwrap_or_default());
        let mut now_ours = None;
        let v = op_edit(db, reference, edit, |old, new| {
            if old.text == new.text {
                return Ok(());
            }
            if self.wrote.get(&old.id) == Some(&old.text) || !append {
                now_ours = Some((new.id.clone(), new.text.clone()));
            }
            if append { Ok(()) } else { self.keep(db, old) }
        })?;
        if v["elsewhere"].as_bool() == Some(true) {
            return err(not_there(&v, &wanted));
        }
        self.wrote.extend(now_ours);
        Ok(v)
    }

    /// Restores a version, keeping the text it replaces as `edit` does. The text that comes back may be
    /// the user's own, so it does not count as written by this run.
    fn restore(&mut self, db: &Database, reference: &str, n: i32) -> Result<Value, CliError> {
        op_restore(db, reference, n, |old, _| self.keep(db, old))
    }

    /// Answers wait_for_prompt at once when a prompt is there. Otherwise the wait goes on between other
    /// calls, and `look` answers it: None.
    fn wait(&mut self, id: &Value, args: &Value) -> Result<Option<Value>, CliError> {
        let seconds = args.get("seconds").and_then(Value::as_u64).unwrap_or(wait::TOOL_SECONDS);
        if !(1..=wait::TOOL_MAX_SECONDS).contains(&seconds) {
            return err(format!("seconds is from 1 to {}", wait::TOOL_MAX_SECONDS));
        }
        if self.waits.len() >= MAX_WAITS {
            return err(format!("{} calls are waiting already", MAX_WAITS));
        }
        let timeout = Some(std::time::Duration::from_secs(seconds));
        let mut waiting = wait::Waiting::new(wait::Wanted { category: str_arg(args, "category"), context: str_arg(args, "context"), take: str_arg(args, "take"), timeout }, wait::TOOL_PATIENCE)?;
        if let wait::Look::Found(v) = waiting.look()? {
            return Ok(Some(found(v)));
        }
        self.waits.push((id.clone(), waiting));
        Ok(None)
    }

    /// When the next wait is due to look.
    fn next_look(&self) -> Option<std::time::Instant> {
        self.waits.iter().map(|(_, waiting)| waiting.due).min()
    }

    /// Lets the wait that is due look once, and sends its answer if it is over. Only one looks at a time,
    /// so the client's messages are read in between.
    fn look(&mut self) -> io::Result<()> {
        let Some(i) = (0..self.waits.len()).min_by_key(|i| self.waits[*i].1.due) else { return Ok(()) };
        let waiting = &mut self.waits[i].1;
        let answer = match waiting.look() {
            Ok(wait::Look::GoOn) => return Ok(()),
            Ok(wait::Look::Over) => Ok(nothing_came(waiting)),
            Ok(wait::Look::Found(v)) => Ok(found(v)),
            Err(e) => Err(e),
        };
        let (id, _) = self.waits.remove(i);
        say(&tool_reply(&id, answer))
    }

    /// Saves a text that is about to be replaced as a version, unless this run wrote it or it is saved already.
    fn keep(&self, db: &Database, old: &Prompt) -> Result<(), CliError> {
        if self.wrote.get(&old.id) == Some(&old.text) || db.get_prompt_versions(&old.id)?.iter().any(|v| v.content == old.text && !v.id.starts_with("auto-")) {
            return Ok(());
        }
        db.checkpoint(&old.id, &old.text, Some("Before an agent changed it".into()))?;
        Ok(())
    }
}

fn mcp_tools(allow_write: bool) -> Value {
    let mut tools = json!([
        {
            "name": "list_prompts",
            "description": "List the prompts in the user's PromptPro library: id, first line, category, context, favourite and the names of the blanks to fill.",
            "inputSchema": { "type": "object", "properties": {
                "category": { "type": "string", "description": "Only this category" },
                "context": { "type": "string", "description": "Only this context, by name" },
                "library": { "type": "string", "description": "Only the prompts in this library, by name" },
                "search": { "type": "string", "description": "Only prompts whose text contains this" },
                "favorites": { "type": "boolean", "description": "Only favourites" },
                "sort": { "type": "string", "enum": SORTS, "description": "The order; favourites first if left out" },
                "limit": { "type": "integer", "minimum": 1, "description": "At most this many; matching in the answer says how many there are" }
            }, "additionalProperties": false }
        },
        {
            "name": "show_prompt",
            "description": "Show one prompt's full text and its blanks, with defaults and allowed values.",
            "inputSchema": { "type": "object", "properties": {
                "prompt": { "type": "string", "description": "The prompt's id, the start of its id, or words from its first line" }
            }, "required": ["prompt"], "additionalProperties": false }
        },
        {
            "name": "use_prompt",
            "description": "Fill a prompt's blanks and return the finished text. Files are never read or written, and the user's clipboard is never read: pass clipboard text yourself if the prompt uses it.",
            "inputSchema": { "type": "object", "properties": {
                "prompt": { "type": "string", "description": "The prompt's id, the start of its id, or words from its first line" },
                "values": { "type": "object", "additionalProperties": { "type": "string" }, "description": "A value for each blank, by name" },
                "clipboard": { "type": "string", "description": "Text for the prompt's clipboard and selection" },
                "clips": { "type": "array", "items": { "type": "string" }, "description": "Texts for the prompt's [POPCLIP] codes, in order" }
            }, "required": ["prompt"], "additionalProperties": false }
        },
        {
            "name": "inspect_text",
            "description": "Check text for secrets (API keys, tokens, private keys, passwords, card numbers) with PromptPro's rules. Returns the kind and line of each, never the secret.",
            "inputSchema": { "type": "object", "properties": {
                "text": { "type": "string" }
            }, "required": ["text"], "additionalProperties": false }
        },
        {
            "name": "prompt_history",
            "description": "List the earlier versions kept of a prompt, newest first, each with its number, time, note and first line. With version, return that version's full text.",
            "inputSchema": { "type": "object", "properties": {
                "prompt": { "type": "string", "description": "The prompt's id, the start of its id, or words from its first line" },
                "version": { "type": "integer", "minimum": 1, "description": "The number of the version to read" }
            }, "required": ["prompt"], "additionalProperties": false }
        },
        {
            "name": "wait_for_prompt",
            "description": "Wait until a prompt is in a category or context, and return it as show_prompt does. One that is already there is returned at once. If none comes in time, found is false: call the tool again to go on waiting.",
            "inputSchema": { "type": "object", "properties": {
                "category": { "type": "string", "description": "The category to wait for" },
                "context": { "type": "string", "description": "The context to wait for, by name" },
                "seconds": { "type": "integer", "minimum": 1, "maximum": wait::TOOL_MAX_SECONDS, "description": format!("How long to wait; {} if left out, at most {}", wait::TOOL_SECONDS, wait::TOOL_MAX_SECONDS) }
            }, "additionalProperties": false }
        }
    ]);
    if let (true, Some(list)) = (allow_write, tools.as_array_mut()) {
        if let Some(wait) = list.iter_mut().find(|t| t["name"] == "wait_for_prompt") {
            wait["inputSchema"]["properties"]["take"] = json!({ "type": "string", "description": "Move the prompt to this category at once, so that no other agent gets it too" });
        }
        list.push(json!({
            "name": "restore_prompt",
            "description": "Give a prompt the text of one of its earlier versions, by the number prompt_history shows. The text it replaces is kept as a version.",
            "inputSchema": { "type": "object", "properties": {
                "prompt": { "type": "string", "description": "The prompt's id, the start of its id, or words from its first line" },
                "version": { "type": "integer", "minimum": 1, "description": "The version's number" }
            }, "required": ["prompt", "version"], "additionalProperties": false }
        }));
        list.push(json!({
            "name": "favorite_prompt",
            "description": "Mark a prompt as a favourite, or unmark it.",
            "inputSchema": { "type": "object", "properties": {
                "prompt": { "type": "string", "description": "The prompt's id, the start of its id, or words from its first line" },
                "favorite": { "type": "boolean", "description": "false unmarks it; true if left out" }
            }, "required": ["prompt"], "additionalProperties": false }
        }));
        list.push(json!({
            "name": "add_prompt",
            "description": "Save a new prompt in the user's PromptPro library. Returns its id.",
            "inputSchema": { "type": "object", "properties": {
                "text": { "type": "string", "description": "The prompt's full text" },
                "category": { "type": "string", "description": "Its category; General if left out" }
            }, "required": ["text"], "additionalProperties": false }
        }));
        list.push(json!({
            "name": "edit_prompt",
            "description": "Replace one prompt's text, its category, or both, or add to its text with append. The old text stays in the prompt's history, where the user can restore it. When others may edit the same prompt, add with append, and pass if_category to take a prompt that only one may take.",
            "inputSchema": { "type": "object", "properties": {
                "prompt": { "type": "string", "description": "The prompt's id, the start of its id, or words from its first line" },
                "text": { "type": "string", "description": "The new full text; it replaces the old text" },
                "append": { "type": "string", "description": "Text to add on a new line at the end, instead of text" },
                "category": { "type": "string", "description": "The new category" },
                "if_category": { "type": "string", "description": "Change the prompt only while it is in this category; otherwise nothing changes and the call fails" }
            }, "required": ["prompt"], "additionalProperties": false }
        }));
    }
    tools
}

fn version_arg(args: &Value) -> Result<Option<i32>, CliError> {
    match args.get("version").and_then(Value::as_u64) {
        None => Ok(None),
        Some(n) => i32::try_from(n).ok().filter(|n| *n > 0).map(Some).ok_or_else(|| CliError(format!("{} is not a version number; prompt_history lists them", n))),
    }
}

fn str_arg(args: &Value, key: &str) -> Option<String> {
    args.get(key).and_then(Value::as_str).map(str::to_string)
}

fn mcp_call(name: &str, args: &Value, session: &mut Session) -> Result<Value, CliError> {
    match name {
        "add_prompt" => {
            let text = str_arg(args, "text").ok_or_else(|| CliError("text is required".into()))?;
            session.add(&open_library_to_write()?, text, str_arg(args, "category").as_deref())
        }
        "edit_prompt" => {
            let reference = str_arg(args, "prompt").ok_or_else(|| CliError("prompt is required".into()))?;
            let (text, append) = (str_arg(args, "text"), str_arg(args, "append"));
            if text.is_some() && append.is_some() {
                return err("give text or append, not both");
            }
            let edit = Edit { append: append.is_some(), text: text.or(append), category: str_arg(args, "category"), context: None, if_category: str_arg(args, "if_category") };
            session.edit(&open_library_to_write()?, &reference, edit)
        }
        "restore_prompt" => {
            let reference = str_arg(args, "prompt").ok_or_else(|| CliError("prompt is required".into()))?;
            let n = version_arg(args)?.ok_or_else(|| CliError("version is required".into()))?;
            session.restore(&open_library_to_write()?, &reference, n)
        }
        "favorite_prompt" => {
            let reference = str_arg(args, "prompt").ok_or_else(|| CliError("prompt is required".into()))?;
            op_favorite(&open_library_to_write()?, &reference, args.get("favorite").and_then(Value::as_bool).unwrap_or(true))
        }
        "prompt_history" => {
            let reference = str_arg(args, "prompt").ok_or_else(|| CliError("prompt is required".into()))?;
            op_history(&open_library()?, &reference, version_arg(args)?)
        }
        "list_prompts" => op_list(
            &open_library()?,
            &ListFilter {
                category: str_arg(args, "category"),
                context: str_arg(args, "context"),
                library: str_arg(args, "library"),
                search: str_arg(args, "search"),
                favorites: args.get("favorites").and_then(Value::as_bool).unwrap_or(false),
                sort: str_arg(args, "sort"),
                limit: args.get("limit").and_then(Value::as_u64).map(|n| n as usize),
            },
        ),
        "show_prompt" => op_show(&open_library()?, &str_arg(args, "prompt").ok_or_else(|| CliError("prompt is required".into()))?),
        "use_prompt" => {
            let reference = str_arg(args, "prompt").ok_or_else(|| CliError("prompt is required".into()))?;
            let mut values = HashMap::new();
            if let Some(obj) = args.get("values").and_then(Value::as_object) {
                for (k, v) in obj {
                    let v = v.as_str().ok_or_else(|| CliError(format!("the value for {} must be text", k)))?;
                    values.insert(k.clone(), v.to_string());
                }
            }
            let clipboard = str_arg(args, "clipboard");
            if clipboard.as_ref().is_some_and(|c| c.len() > MAX_INPUT) {
                return err(format!("clipboard is larger than {}", size(MAX_INPUT)));
            }
            let clips: Vec<String> = args.get("clips").and_then(Value::as_array).into_iter().flatten().filter_map(Value::as_str).map(str::to_string).collect();
            if clips.iter().map(String::len).sum::<usize>() > MAX_INPUT {
                return err(format!("clips are larger than {}", size(MAX_INPUT)));
            }
            let db = open_library()?;
            // op_use's own message is for the terminal (pipe text or --clipboard); a tool caller passes an argument.
            if clipboard.is_none() && needs_text(op_show(&db, &reference)?["text"].as_str().unwrap_or("")) {
                return err("this prompt uses the clipboard or selection: pass its text in the clipboard argument");
            }
            op_use(&db, &reference, &values, clipboard, &clips).map_err(|CliError(m)| {
                CliError(if m.starts_with(TOO_FEW_CLIPS) || m.starts_with(NO_SUCH_CLIP) { format!("{m}. Pass them in the clips argument, in order") } else { m })
            })
        }
        "inspect_text" => {
            let text = str_arg(args, "text").ok_or_else(|| CliError("text is required".into()))?;
            if text.len() > MAX_INPUT {
                return err(format!("text is larger than {}", size(MAX_INPUT)));
            }
            Ok(op_inspect(&text))
        }
        other => err(format!("unknown tool: {}", other)),
    }
}

/// The argument that carries clipboard and selection text for a prompt that uses them.
const CLIP_ARG: &str = "clipboard";

/// Lowercase words of a prompt's first line joined by '-', whole words only, at most 40 characters.
fn slug(t: &str) -> String {
    let mut out = String::new();
    for word in t.split(|c: char| !c.is_ascii_alphanumeric()).filter(|w| !w.is_empty()) {
        if !out.is_empty() && out.len() + 1 + word.len() > 40 {
            break;
        }
        if !out.is_empty() {
            out.push('-');
        }
        out.extend(word.chars().take(40).map(|c| c.to_ascii_lowercase()));
    }
    out
}

/// Each prompt's MCP name: its first line as a slug, with its short id added when another prompt
/// has the same slug (or the slug is empty), so every name is unique.
fn prompt_names(prompts: &[Prompt]) -> Vec<String> {
    let slugs: Vec<String> = prompts.iter().map(|p| slug(&title(p))).collect();
    slugs
        .iter()
        .zip(prompts)
        .map(|(s, p)| {
            if s.is_empty() {
                short_id(p)
            } else if slugs.iter().filter(|o| *o == s).count() > 1 {
                format!("{}-{}", s, short_id(p))
            } else {
                s.clone()
            }
        })
        .collect()
}

/// prompts/list: every prompt, its blanks as arguments (required unless they have a default).
fn op_prompts(db: &Database) -> Result<Value, CliError> {
    let prompts = db.get_prompts()?;
    let names = prompt_names(&prompts);
    let list: Vec<Value> = prompts
        .iter()
        .zip(&names)
        .map(|(p, name)| {
            let mut args: Vec<Value> = blanks(&p.text)
                .iter()
                .map(|s| {
                    let hint = if !s.options.is_empty() {
                        format!("One of: {}", s.options.join(", "))
                    } else if let Some(d) = &s.default_value {
                        format!("Default: {}", d)
                    } else {
                        String::new()
                    };
                    json!({ "name": s.name, "description": hint, "required": s.default_value.is_none() })
                })
                .collect();
            if uses_clipboard(&p.text) {
                args.push(json!({ "name": CLIP_ARG, "description": "Text the prompt uses as the clipboard and selection", "required": true }));
            }
            json!({ "name": name, "title": truncate(&title(p), 60), "description": format!("{} ({})", truncate(&title(p), 80), p.category), "arguments": args })
        })
        .collect();
    Ok(json!({ "prompts": list }))
}

/// prompts/get: fills the named prompt as use_prompt does and returns it as one user message.
fn op_get_prompt(db: &Database, name: &str, args: &Value) -> Result<Value, CliError> {
    let prompts = db.get_prompts()?;
    let names = prompt_names(&prompts);
    let Some(i) = names.iter().position(|n| n == name) else {
        return err(format!("no prompt named '{}'; prompts/list gives the names", name));
    };
    let p = &prompts[i];
    let mut values = HashMap::new();
    let mut clipboard = None;
    if let Some(obj) = args.as_object() {
        for (k, v) in obj {
            let v = v.as_str().ok_or_else(|| CliError(format!("the value for {} must be text", k)))?;
            // A client may send an argument it was not given as empty text: treat it as not given.
            if v.is_empty() {
                continue;
            }
            if k == CLIP_ARG && uses_clipboard(&p.text) {
                if v.len() > MAX_INPUT {
                    return err(format!("clipboard is larger than {}", size(MAX_INPUT)));
                }
                clipboard = Some(v.to_string());
            } else {
                values.insert(k.clone(), v.to_string());
            }
        }
    }
    if uses_clipboard(&p.text) && clipboard.is_none() {
        return err("this prompt uses the clipboard or selection: give its text in the clipboard argument");
    }
    let filled = op_use(db, &p.id, &values, clipboard, &[])?;
    Ok(json!({
        "description": title(p),
        "messages": [{ "role": "user", "content": { "type": "text", "text": filled["text"] } }]
    }))
}

/// Checks a tool call's arguments against the tool's own inputSchema, so a mistyped one is refused
/// instead of ignored. An optional argument sent as null counts as not given.
fn check_arguments(tool: &str, args: &Value, allow_write: bool) -> Result<(), String> {
    let tools = mcp_tools(allow_write);
    let schema = tools.as_array().into_iter().flatten().find(|t| t["name"] == tool).map(|t| t["inputSchema"].clone()).unwrap_or_default();
    let given = args.as_object().ok_or("arguments must be an object")?;
    for name in schema["required"].as_array().into_iter().flatten().filter_map(Value::as_str) {
        if given.get(name).map_or(true, Value::is_null) {
            return Err(format!("{name} is required"));
        }
    }
    for (name, value) in given.iter().filter(|(_, v)| !v.is_null()) {
        match schema["properties"][name]["type"].as_str() {
            None => return Err(format!("{tool} does not take {name}")),
            Some("string") if !value.is_string() => return Err(format!("{name} must be text")),
            Some("integer") if !value.is_u64() => return Err(format!("{name} must be a whole number")),
            Some("boolean") if !value.is_boolean() => return Err(format!("{name} must be true or false")),
            Some("array") if !value.as_array().is_some_and(|a| a.iter().all(Value::is_string)) => return Err(format!("{name} must be a list of texts")),
            Some("object") => {
                let members = value.as_object().ok_or(format!("{name} must be an object"))?;
                if let Some((key, _)) = members.iter().find(|(_, v)| !v.is_string()) {
                    return Err(format!("{name}.{key} must be text"));
                }
            }
            _ => {}
        }
    }
    Ok(())
}

fn found(mut v: Value) -> Value {
    v["found"] = json!(true);
    v
}

fn nothing_came(waiting: &wait::Waiting) -> Value {
    json!({ "found": false, "waited_seconds": waiting.waited().as_secs() })
}

/// A tool's answer, or what went wrong, as the reply to a request.
fn tool_reply(id: &Value, answer: Result<Value, CliError>) -> Value {
    let result = match answer {
        Ok(v) => json!({ "content": [{ "type": "text", "text": v.to_string() }], "structuredContent": v, "isError": false }),
        Err(CliError(m)) => {
            let m = m.replace(LIST_HINT, "Call list_prompts to see the prompts.");
            json!({ "content": [{ "type": "text", "text": m }], "isError": true })
        }
    };
    json!({"jsonrpc": "2.0", "id": id, "result": result})
}

/// Sends one message.
fn say(message: &Value) -> io::Result<()> {
    let mut out = io::stdout().lock();
    writeln!(out, "{}", message)?;
    out.flush()
}

/// Answers one JSON-RPC message; None for a notification, and for a wait that answers later.
fn mcp_handle(line: &str, session: &mut Session) -> Option<Value> {
    let msg: Value = match serde_json::from_str(line) {
        Ok(v) => v,
        Err(e) => return Some(json!({"jsonrpc": "2.0", "id": null, "error": {"code": -32700, "message": format!("parse error: {}", e)}})),
    };
    if !msg.is_object() || (msg.get("id").is_some() && ["method", "result", "error"].iter().all(|k| msg.get(k).is_none())) {
        let id = msg.get("id").cloned().unwrap_or(Value::Null);
        return Some(json!({"jsonrpc": "2.0", "id": id, "error": {"code": -32600, "message": "not a JSON-RPC request"}}));
    }
    if msg["method"] == "notifications/cancelled" {
        session.waits.retain(|(id, _)| *id != msg["params"]["requestId"]);
    }
    let id = msg.get("id").cloned()?; // no id: a notification, never answered
    msg.get("method")?; // a response to a request this server never makes
    let method = msg.get("method").and_then(Value::as_str).unwrap_or("");
    let params = msg.get("params").cloned().unwrap_or(Value::Null);
    let result = match method {
        "initialize" => {
            let asked = params.get("protocolVersion").and_then(Value::as_str).unwrap_or("");
            let version = if MCP_VERSIONS.contains(&asked) { asked } else { MCP_VERSIONS[0] };
            json!({
                "protocolVersion": version,
                "capabilities": { "tools": {}, "prompts": {} },
                "serverInfo": { "name": "promptpro", "version": env!("CARGO_PKG_VERSION") },
                "instructions": if session.allow_write {
                    "The user's PromptPro prompt library. You can read it, wait for a prompt, add prompts, edit them, restore an earlier version and mark favourites; you cannot delete any. Change a prompt only when the user asks for it. No file is read or written, and the clipboard is never read."
                } else {
                    "Read-only access to the user's PromptPro prompt library. Nothing is written to the library, no file is read or written, and the clipboard is never read."
                }
            })
        }
        "ping" => json!({}),
        "tools/list" => json!({ "tools": mcp_tools(session.allow_write) }),
        "prompts/list" | "prompts/get" => {
            let answer = open_library().and_then(|db| {
                if method == "prompts/list" {
                    op_prompts(&db)
                } else {
                    let name = params.get("name").and_then(Value::as_str).unwrap_or("");
                    op_get_prompt(&db, name, &params.get("arguments").cloned().unwrap_or_else(|| json!({})))
                }
            });
            match answer {
                Ok(v) => v,
                Err(CliError(m)) => {
                    let m = m.replace(LIST_HINT, "prompts/list gives the names.");
                    // A missing value names the blank; the --set advice is for the terminal.
                    let m = match m.find(". Give ") { Some(i) if m.starts_with("missing a value") => m[..i].to_string(), _ => m };
                    return Some(json!({"jsonrpc": "2.0", "id": id, "error": {"code": -32602, "message": m}}));
                }
            }
        }
        "tools/call" => {
            let name = params.get("name").and_then(Value::as_str).unwrap_or("");
            let args = params.get("arguments").filter(|a| !a.is_null()).cloned().unwrap_or_else(|| json!({}));
            if !mcp_tools(session.allow_write).as_array().into_iter().flatten().any(|t| t["name"] == name) {
                return Some(json!({"jsonrpc": "2.0", "id": id, "error": {"code": -32602, "message": format!("unknown tool: {}", name)}}));
            }
            if let Err(m) = check_arguments(name, &args, session.allow_write) {
                return Some(json!({"jsonrpc": "2.0", "id": id, "error": {"code": -32602, "message": m}}));
            }
            let answer = if name == "wait_for_prompt" { session.wait(&id, &args).transpose()? } else { mcp_call(name, &args, session) };
            return Some(tool_reply(&id, answer));
        }
        _ => return Some(json!({"jsonrpc": "2.0", "id": id, "error": {"code": -32601, "message": format!("method not found: {}", method)}})),
    };
    Some(json!({"jsonrpc": "2.0", "id": id, "result": result}))
}

/// Reads on to the end of the line without keeping any of it.
fn skip_line(reader: &mut impl BufRead) -> io::Result<()> {
    loop {
        let part = reader.fill_buf()?;
        let (n, end) = part.iter().position(|b| *b == b'\n').map_or((part.len(), part.is_empty()), |i| (i + 1, true));
        reader.consume(n);
        if end {
            return Ok(());
        }
    }
}

/// Reads the client's messages, one a line, until it is gone. It never holds more than MAX_INPUT bytes of
/// one; None stands for a longer one. This runs beside the server and does not touch the library.
fn read_messages(send: std::sync::mpsc::SyncSender<io::Result<Option<Vec<u8>>>>) {
    let mut reader = io::stdin().lock();
    loop {
        let mut line = Vec::new();
        let message = match (&mut reader).take(MAX_INPUT as u64 + 1).read_until(b'\n', &mut line) {
            Ok(0) => return,
            Ok(_) if line.len() > MAX_INPUT && !line.ends_with(b"\n") => skip_line(&mut reader).map(|_| None),
            Ok(_) => Ok(Some(line)),
            Err(e) => Err(e),
        };
        let failed = message.is_err();
        if send.send(message).is_err() || failed {
            return;
        }
    }
}

fn cmd_mcp(args: &[String]) -> Result<i32, CliError> {
    use std::sync::mpsc::{sync_channel, RecvTimeoutError};
    let allow_write = match args {
        [] => false,
        [a] if a == "--allow-write" => true,
        _ => return err("mcp takes only --allow-write"),
    };
    let mut session = Session { allow_write, ..Default::default() };
    let (send, messages) = sync_channel(1);
    std::thread::spawn(move || read_messages(send));
    loop {
        // Messages come before a look, so a wait that was cancelled takes nothing.
        let message = match session.next_look() {
            None => messages.recv().map_err(|_| RecvTimeoutError::Disconnected),
            Some(due) => messages.recv_timeout(due.saturating_duration_since(std::time::Instant::now())),
        };
        let line = match message {
            Ok(line) => line?,
            Err(RecvTimeoutError::Timeout) => {
                session.look()?;
                continue;
            }
            // The client is gone or sends no more: nobody would get the prompt that a wait takes.
            Err(RecvTimeoutError::Disconnected) => {
                for (id, waiting) in &session.waits {
                    say(&tool_reply(id, Ok(nothing_came(waiting))))?;
                }
                return Ok(0);
            }
        };
        let reply = match line {
            None => Some(json!({"jsonrpc": "2.0", "id": null, "error": {"code": -32600, "message": format!("message larger than {}", size(MAX_INPUT))}})),
            Some(line) => {
                let text = String::from_utf8_lossy(&line);
                if text.trim().is_empty() {
                    continue;
                }
                mcp_handle(text.trim(), &mut session)
            }
        };
        if let Some(r) = reply {
            say(&r)?;
        }
    }
}

// ---------- main ----------

const HELP_COMMANDS: [&str; 24] =
    ["list", "show", "use", "inspect", "add", "edit", "wait", "favorite", "delete", "category", "context", "library", "checkpoint", "history", "restore", "pin", "inbox", "backup", "export", "import", "compare", "key", "completion", "mcp"];

/// Whether -h or --help is one of the arguments, and not the value of an option such as --set.
fn asks_for_help(rest: &[String]) -> bool {
    rest.iter().enumerate().any(|(i, a)| {
        (a == "-h" || a == "--help") && !(i > 0 && ["--set", "--category", "--if-category", "--context", "--library", "--take", "--note", "--description", "--search"].contains(&rest[i - 1].as_str()))
    })
}

/// One command's part of USAGE: each way to call it with what that does, and the --json note where it applies.
fn command_usage(cmd: &str) -> String {
    let (own, more, about) = (format!("  {} ", cmd), " ".repeat(10), " ".repeat(25));
    let mut forms: Vec<(String, Vec<&str>)> = Vec::new();
    let mut inside = false;
    for l in USAGE.lines() {
        if l.starts_with(&own) {
            let (synopsis, said) = l.trim().split_once("  ").unwrap_or((l.trim(), ""));
            forms.push((synopsis.to_string(), Some(said.trim()).filter(|s| !s.is_empty()).into_iter().collect()));
            inside = true;
        } else if let (true, true, Some((synopsis, said))) = (inside, l.starts_with(&more), forms.last_mut()) {
            if l.starts_with(&about) {
                said.push(l.trim());
            } else {
                *synopsis += &format!(" {}", l.trim());
            }
        } else {
            inside = false;
        }
    }
    let forms: Vec<String> = forms.iter().map(|(synopsis, said)| format!("Usage: promptpro {}\n\n{}\n", synopsis, said.join("\n"))).collect();
    let json = if ["mcp", "completion"].contains(&cmd) { "" } else { "\nAdd --json for one JSON object on stdout.\n" };
    format!("{}{}", forms.join("\n"), json)
}

fn run(args: &[String]) -> Result<i32, CliError> {
    let (cmd, rest) = match args.split_first() {
        Some((c, r)) => (c.as_str(), r),
        None => {
            eprint!("{}", USAGE);
            return Ok(EXIT_ERROR);
        }
    };
    if HELP_COMMANDS.contains(&cmd) && asks_for_help(rest) {
        print!("{}", command_usage(cmd));
        return Ok(0);
    }
    match cmd {
        "-h" | "--help" | "help" => {
            print!("{}", USAGE);
            Ok(0)
        }
        "-V" | "--version" | "version" => {
            println!("promptpro {}", env!("CARGO_PKG_VERSION"));
            Ok(0)
        }
        "list" => cmd_list(rest),
        "show" => cmd_show(rest),
        "use" => cmd_use(rest),
        "inspect" => cmd_inspect(rest),
        "add" => cmd_add(rest),
        "edit" => cmd_edit(rest),
        "wait" => wait::cmd_wait(rest),
        "checkpoint" => keep::cmd_checkpoint(rest),
        "pin" => keep::cmd_pin(rest),
        "inbox" => keep::cmd_inbox(rest),
        "backup" => keep::cmd_backup(rest),
        "favorite" | "favourite" => cmd_favorite(rest),
        "delete" => cmd_delete(rest),
        "category" => organize::cmd_category(rest),
        "context" => organize::cmd_context(rest),
        "library" => organize::cmd_library(rest),
        "history" => cmd_history(rest),
        "restore" => cmd_restore(rest),
        "export" => cmd_export(rest),
        "import" => cmd_import(rest),
        "compare" => cmd_compare(rest),
        "key" => cmd_key(rest),
        "completion" => cmd_completion(rest),
        "__complete" => Ok(cmd_complete(rest)),
        "mcp" => cmd_mcp(rest),
        other => err(format!("unknown command {}. Run `promptpro --help`.", other)),
    }
}

fn main() {
    end_quietly_when_nobody_reads();
    let args: Vec<String> = std::env::args().skip(1).collect();
    let code = match run(&args) {
        Ok(c) => c,
        Err(CliError(m)) => {
            eprintln!("promptpro: {}", visible(&m));
            EXIT_ERROR
        }
    };
    std::process::exit(code);
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::Utc;

    fn prompt(id: &str, text: &str) -> Prompt {
        Prompt {
            id: id.into(),
            user_id: "u".into(),
            text: text.into(),
            category: "General".into(),
            context_id: "c".into(),
            created_at: Utc::now(),
            updated_at: Utc::now(),
            is_favorite: false,
            last_used: None,
        }
    }

    fn mcp_handle(line: &str) -> Option<Value> {
        super::mcp_handle(line, &mut Session::default())
    }

    #[test]
    fn prompt_names_are_unique_whole_word_slugs() {
        let ps = [
            prompt("aaaa1111-x", "Summarise this.\n{{text}}"),
            prompt("bbbb2222-x", "Summarise this!"),
            prompt("cccc3333-x", "  \n### ---\nbody"),
            prompt("dddd4444-x", "One two three four five six seven eight nine ten"),
        ];
        assert_eq!(prompt_names(&ps), [
            "summarise-this-aaaa1111", // same slug as the next: each gets its short id
            "summarise-this-bbbb2222",
            "cccc3333",                // no words in the first line: the short id alone
            "one-two-three-four-five-six-seven-eight",
        ]);
    }

    fn sample() -> Vec<Prompt> {
        vec![
            prompt("a1b2c3d4-0000", "Review this pull request\nbody"),
            prompt("a1b2ffff-0000", "Review a design doc"),
            prompt("deadbeef-0000", "Commit message for {{clipboard}}"),
        ]
    }

    #[test]
    fn a_prompt_is_found_by_id_id_start_or_first_line_words() {
        let p = sample();
        assert_eq!(find_prompt(&p, "deadbeef-0000").unwrap().id, "deadbeef-0000");
        assert_eq!(find_prompt(&p, "dead").unwrap().id, "deadbeef-0000");
        assert_eq!(find_prompt(&p, "pull request").unwrap().id, "a1b2c3d4-0000");
        assert_eq!(find_prompt(&p, "REVIEW A DESIGN DOC").unwrap().id, "a1b2ffff-0000");
    }

    #[test]
    fn a_first_line_that_starts_with_the_words_wins_over_one_that_only_contains_them() {
        let p = vec![prompt("11110000-0000", "Read the notes and summarise them"), prompt("22220000-0000", "Summarise {{topic}}")];
        assert_eq!(find_prompt(&p, "summarise").unwrap().id, "22220000-0000");
        // Two that start with the words are still ambiguous, and only those two are listed.
        let p = vec![p[0].clone(), p[1].clone(), prompt("33330000-0000", "Summarise a meeting")];
        let e = find_prompt(&p, "summarise").unwrap_err().0;
        assert!(e.contains("matches 2 prompts") && !e.contains("11110000"), "{e}");
    }

    #[test]
    fn an_ambiguous_or_unknown_reference_is_an_error_that_lists_the_candidates() {
        let p = sample();
        let e = find_prompt(&p, "a1b2").unwrap_err().0;
        assert!(e.contains("matches 2 prompts") && e.contains("a1b2c3d4") && e.contains("a1b2ffff"), "{e}");
        assert!(find_prompt(&p, "review").unwrap_err().0.contains("matches 2"));
        assert!(find_prompt(&p, "nothing like it").unwrap_err().0.contains("no prompt matches"));
        assert!(find_prompt(&p, "  ").is_err());
        // Three characters are not enough to match by id.
        let e = find_prompt(&p, "dea").unwrap_err().0;
        assert!(e.contains("too short") && e.contains("at least 4 characters"), "{e}");
        assert!(find_prompt(&p, "zzz").unwrap_err().0.contains("no prompt matches"), "a short start that matches no id");
        assert_eq!((size(MAX_INPUT), size(MAX_VALUE)), ("1 MiB".to_string(), "64 KiB".to_string()));
    }

    #[test]
    fn blanks_leave_out_system_values_and_includes_and_repeat_once() {
        let names: Vec<String> = blanks("{{a}} {{clipboard}} {{date}} {{include:x}} {{a}} {{b:default}}").into_iter().map(|s| s.name).collect();
        assert_eq!(names, vec!["a", "b"]);
        assert!(uses_clipboard("x {{clipboard}}"));
        assert!(uses_clipboard("x {{selection}}"));
        assert!(!uses_clipboard("x {{topic}}"));
        assert!(uses_clipboard("x [CLIPBOARD] y"));
        assert!(uses_clipboard("{{clip:2}} and {{clipboard | trim}}"));
        assert!(blanks("{{file:/tmp/a.txt}} {{topic}}").iter().map(|s| s.name.as_str()).eq(["topic"]));
        assert!(!uses_clipboard("Paste what is on the clipboard here: {{text}}"), "the word alone is not a token");
    }

    #[test]
    fn mcp_answers_initialize_tools_list_and_ignores_notifications() {
        let init = mcp_handle(r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26"}}"#).unwrap();
        assert_eq!(init["result"]["protocolVersion"], "2025-03-26");
        assert_eq!(init["result"]["serverInfo"]["name"], "promptpro");
        let unknown = mcp_handle(r#"{"jsonrpc":"2.0","id":2,"method":"initialize","params":{"protocolVersion":"1999-01-01"}}"#).unwrap();
        assert_eq!(unknown["result"]["protocolVersion"], MCP_VERSIONS[0]);
        assert!(mcp_handle(r#"{"jsonrpc":"2.0","method":"notifications/initialized"}"#).is_none());
        let tools = mcp_handle(r#"{"jsonrpc":"2.0","id":3,"method":"tools/list"}"#).unwrap();
        let names: Vec<&str> = tools["result"]["tools"].as_array().unwrap().iter().map(|t| t["name"].as_str().unwrap()).collect();
        assert_eq!(names, vec!["list_prompts", "show_prompt", "use_prompt", "inspect_text", "prompt_history", "wait_for_prompt"]);
        let bad = mcp_handle("{not json").unwrap();
        assert_eq!(bad["error"]["code"], -32700);
        let missing = mcp_handle(r#"{"jsonrpc":"2.0","id":4,"method":"resources/list"}"#).unwrap();
        assert_eq!(missing["error"]["code"], -32601);
    }

    #[test]
    fn mcp_inspect_reports_the_kind_and_never_the_secret() {
        let key = format!("sk-ant-api03-{}", "A".repeat(40));
        let reply = mcp_handle(&json!({"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"inspect_text","arguments":{"text": format!("line one\nkey {}", key)}}}).to_string()).unwrap();
        let r = &reply["result"];
        assert_eq!(r["isError"], false);
        assert_eq!(r["structuredContent"]["secrets_found"], true);
        assert_eq!(r["structuredContent"]["findings"][0]["line"], 2);
        assert!(!reply.to_string().contains(&key), "the secret was echoed");
    }

    #[test]
    fn a_bad_date_format_fails_that_use_and_names_the_format() {
        let (_d, db) = library();
        op_add(&db, r#"Report for [DATE FORMAT="%Q"]"#.into(), None, None, false).unwrap();
        let e = op_use(&db, "report", &HashMap::new(), None, &[]).unwrap_err().0;
        assert!(e.contains(r#"[DATE FORMAT="%Q"]"#), "{e}");
        let name = prompt_names(&db.get_prompts().unwrap()).remove(0);
        assert!(op_get_prompt(&db, &name, &json!({})).unwrap_err().0.contains("%Q"));
    }

    #[test]
    fn each_popclip_takes_the_next_clip_given() {
        let (_d, db) = library();
        op_add(&db, "Weigh [POPCLIP] against {{popclip | trim}}".into(), None, None, false).unwrap();
        op_add(&db, "Sort [POPCLIP] by [CLIPBOARD]".into(), None, None, false).unwrap();
        let clips = |c: &[&str]| c.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        let use_it = |name: &str, clip: Option<&str>, c: &[&str]| {
            op_use(&db, name, &HashMap::new(), clip.map(String::from), &clips(c)).map(|v| v["text"].as_str().unwrap().to_string()).map_err(|e| e.0)
        };
        assert_eq!(use_it("Weigh", None, &["a [DATE] [POPCLIP]", " b "]).unwrap(), "Weigh a [DATE] [POPCLIP] against b", "a clip's own codes stay as they are");
        assert_eq!(use_it("Weigh", None, &["a"]).unwrap_err(), "this prompt takes 2 clips, and 1 was given");
        assert_eq!(use_it("Weigh", None, &[]).unwrap_err(), "this prompt takes 2 clips, and none was given");
        assert!(use_it("Weigh", None, &["a", "b", "c"]).unwrap_err().starts_with("3 clips were given, and the prompt takes 2"));
        assert_eq!(use_it("Sort", Some("size"), &["a"]).unwrap(), "Sort a by size", "the clipboard stays its own text");
        assert!(use_it("Sort", None, &["a"]).unwrap_err().contains("uses the clipboard"));
        op_add(&db, "Compare {{clip:2}} with [CLIPBOARD(1)]".into(), None, None, false).unwrap();
        assert_eq!(use_it("Compare", None, &["a", "b"]).unwrap(), "Compare b with a", "a clip named by number needs no clipboard");
        assert_eq!(use_it("Compare", None, &["a"]).unwrap_err(), "this prompt uses clip 2, and 1 was given");
        assert!(use_it("Compare", None, &["a", "b", "c"]).unwrap_err().starts_with("3 clips were given, and the prompt takes 2"));
        assert_eq!(use_it("Sort", Some("x"), &[]).unwrap(), "Sort x by x", "piped text alone is the clip too, as before");
    }

    #[test]
    fn tool_arguments_must_match_the_tools_schema() {
        let call = |name: &str, args: Value| {
            mcp_handle(&json!({"jsonrpc":"2.0","id":7,"method":"tools/call","params":{"name":name,"arguments":args}}).to_string()).unwrap()
        };
        for (name, args, said) in [
            ("list_prompts", json!({"favorites": "yes"}), "favorites must be true or false"),
            ("list_prompts", json!("x"), "arguments must be an object"),
            ("list_prompts", json!([]), "arguments must be an object"),
            ("list_prompts", json!({"category": 3}), "category must be text"),
            ("list_prompts", json!({"favourite": true}), "list_prompts does not take favourite"),
            ("show_prompt", json!({}), "prompt is required"),
            ("use_prompt", json!({"prompt": "x", "values": ["a"]}), "values must be an object"),
            ("use_prompt", json!({"prompt": "x", "clips": "a"}), "clips must be a list of texts"),
            ("use_prompt", json!({"prompt": "x", "clips": [1]}), "clips must be a list of texts"),
            ("use_prompt", json!({"prompt": "x", "values": {"n": 5}}), "values.n must be text"),
            ("inspect_text", json!({"text": null}), "text is required"),
        ] {
            let r = call(name, args.clone());
            assert_eq!(r["error"]["code"], -32602, "{name} {args}: {r}");
            assert!(r["error"]["message"].as_str().unwrap().contains(said), "{name} {args}: {r}");
        }
        assert_eq!(call("inspect_text", json!({"text": "plain"}))["result"]["isError"], false);
    }

    #[test]
    fn an_optional_argument_sent_as_null_counts_as_not_given() {
        assert_eq!(check_arguments("list_prompts", &json!({"category": null, "favorites": null}), true), Ok(()));
        assert_eq!(check_arguments("use_prompt", &json!({"prompt": "x", "values": {"a": "b"}, "clipboard": ""}), true), Ok(()));
    }

    #[test]
    fn a_response_gets_no_reply_and_a_message_that_is_no_request_gets_an_error() {
        assert!(mcp_handle(r#"{"jsonrpc":"2.0","id":1,"result":{}}"#).is_none());
        assert!(mcp_handle(r#"{"jsonrpc":"2.0","id":1,"error":{"code":1,"message":"x"}}"#).is_none());
        for bad in [r#"{"jsonrpc":"2.0","id":1}"#, "[]", "3"] {
            assert_eq!(mcp_handle(bad).unwrap()["error"]["code"], -32600, "{bad}");
        }
    }

    #[test]
    fn read_limited_refuses_input_over_the_limit() {
        let ok = vec![b'a'; MAX_INPUT];
        assert_eq!(read_limited(&ok[..], "x").unwrap().len(), MAX_INPUT);
        let big = vec![b'a'; MAX_INPUT + 1];
        assert!(read_limited(&big[..], "x").unwrap_err().0.contains("larger than"));
    }

    #[test]
    fn each_command_answers_help_with_its_own_usage() {
        let args = |a: &[&str]| a.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        assert!(asks_for_help(&args(&["--help"])) && asks_for_help(&args(&["review", "-h"])));
        assert!(!asks_for_help(&args(&["review", "--set", "--help"])), "a value is not a request for help");
        assert_eq!(
            command_usage("use"),
            "Usage: promptpro use <prompt> [--set NAME=VALUE]... [--clip FILE]... [--clipboard]\n\nFill a prompt's blanks and print the result.\nText piped in is used as the clipboard and selection.\nEach --clip FILE fills the next [POPCLIP], in order.\n\nAdd --json for one JSON object on stdout.\n"
        );
        assert_eq!(command_usage("show"), "Usage: promptpro show <prompt>\n\nPrint a prompt and its blanks\n\nAdd --json for one JSON object on stdout.\n");
        assert!(command_usage("list").starts_with("Usage: promptpro list [--category NAME] [--context NAME] [--library NAME] [--search TEXT] [--favorites] [--sort updated|created|used|name|category] [--limit N]\n\nList the prompts"));
        assert!(command_usage("mcp").starts_with("Usage: promptpro mcp [--allow-write]\n\nOffer list, show, use, inspect, history and wait") && !command_usage("mcp").contains("--json"));
        assert!(command_usage("inspect").contains("Exits 1 when something looks like a secret."));
    }

    #[test]
    fn help_leaves_out_no_option_and_no_way_to_call_a_command() {
        let compare = command_usage("compare");
        for part in ["[--input FILE]...", "[--inputs FILE | -]", "[--save]", "[--allow-remote] [--yes]\n\nGive two prompts", "answers yes."] {
            assert!(compare.contains(part), "{part}: {compare}");
        }
        assert!(command_usage("restore").contains("Usage: promptpro restore --deleted <prompt>\n\nBring back a deleted prompt"));
        assert!(command_usage("history").contains("Usage: promptpro history --deleted"));
        let commands: std::collections::BTreeSet<&str> = USAGE.lines().filter(|l| l.starts_with("  ") && !l.starts_with("   ")).filter_map(|l| l.split_whitespace().next()).filter(|w| w.chars().all(|c| c.is_ascii_lowercase())).collect();
        assert!(commands.len() > 12, "{commands:?}");
        for c in commands {
            let usage = command_usage(c);
            assert!(!usage.contains("\n\n\n") && usage.starts_with("Usage: promptpro "), "{c}: {usage}");
        }
    }

    #[test]
    fn many_inputs_come_from_lines_or_from_parts_between_dashes() {
        let texts = |t: &str| several_inputs("list", t).map(|v| v.into_iter().map(|(n, t)| format!("{n}={t}")).collect::<Vec<_>>()).map_err(|e| e.0);
        assert_eq!(texts("\u{feff}one\r\n\r\n  two\n").unwrap(), ["list, line 1=one", "list, line 3=  two"]);
        assert_eq!(texts("a\n\nb\n---\nc --- d\n").unwrap(), ["list, input 1=a\n\nb", "list, input 2=c --- d"]);
        assert_eq!(texts("a\n---\n\n---\nb\n").unwrap_err(), "nothing was sent: input 2 in list is empty");
        assert_eq!(texts(" \n").unwrap_err(), "list holds no input");
    }

    #[test]
    fn only_a_closed_pipe_ends_quietly() {
        let code = if cfg!(windows) { 232 } else { 32 };
        assert!(closed_pipe(&format!("failed printing to stdout: gone (os error {code})")));
        assert!(!closed_pipe("failed printing to stdout: No space left on device (os error 28)") && !closed_pipe("index out of bounds (os error 32)"));
    }

    fn library() -> (tempfile::TempDir, Database) {
        let dir = tempfile::tempdir().unwrap();
        let db = Database::from_path(dir.path().join("t.db")).unwrap();
        (dir, db)
    }

    #[test]
    fn a_prompt_is_added_as_typed_without_its_final_line_break() {
        let (_d, db) = library();
        let v = op_add(&db, "Review {{topic}}\n\nin detail\n".into(), Some(" Coding "), None, true).unwrap();
        let p = db.get_prompts().unwrap().remove(0);
        assert_eq!((v["id"].as_str().unwrap(), v["title"].as_str().unwrap()), (p.id.as_str(), "Review {{topic}}"));
        assert_eq!((p.text.as_str(), p.category.as_str(), p.is_favorite), ("Review {{topic}}\n\nin detail", "Coding", true));
        assert_eq!(op_add(&db, "plain".into(), None, None, false).unwrap()["category"], "General");
    }

    #[test]
    fn blank_or_binary_text_and_bad_categories_change_nothing() {
        let (_d, db) = library();
        for bad in ["", "\n", "  \n ", "a\0b"] {
            assert!(op_add(&db, bad.into(), None, None, false).unwrap_err().0.contains("nothing was changed"), "{bad:?}");
        }
        assert!(op_add(&db, "ok".into(), Some("two\nlines"), None, false).is_err());
        assert!(op_add(&db, "ok".into(), Some("  "), None, false).is_err());
        assert!(db.get_prompts().unwrap().is_empty());
        op_add(&db, "keep me".into(), None, None, false).unwrap();
        assert!(op_edit(&db, "keep me", Edit { text: Some("\n".into()), category: None, ..Default::default() }, |_, _| Ok(())).is_err());
        assert_eq!(db.get_prompts().unwrap()[0].text, "keep me");
    }

    #[test]
    fn an_edit_keeps_the_old_text_and_says_when_nothing_changed() {
        let (_d, db) = library();
        let id = op_add(&db, "first".into(), Some("Writing"), None, true).unwrap()["id"].as_str().unwrap().to_string();
        assert_eq!(op_edit(&db, "first", Edit { text: Some("second\n".into()), category: None, ..Default::default() }, |_, _| Ok(())).unwrap()["changed"], true);
        let p = db.get_prompts().unwrap().remove(0);
        assert_eq!((p.text.as_str(), p.category.as_str(), p.is_favorite), ("second", "Writing", true));
        assert_eq!(db.get_prompt_versions(&id).unwrap()[0].content, "first");

        assert_eq!(op_edit(&db, "second", Edit { text: Some("second".into()), category: None, ..Default::default() }, |_, _| Ok(())).unwrap()["changed"], false);
        assert_eq!(db.get_prompts().unwrap()[0].updated_at, p.updated_at, "an unchanged prompt is not touched");
        op_edit(&db, "second", Edit { text: None, category: Some("Coding".into()), ..Default::default() }, |_, _| Ok(())).unwrap();
        let p = db.get_prompts().unwrap().remove(0);
        assert_eq!((p.text.as_str(), p.category.as_str()), ("second", "Coding"));
        assert!(op_edit(&db, "no such prompt", Edit { text: Some("x".into()), category: None, ..Default::default() }, |_, _| Ok(())).is_err());
    }

    #[test]
    fn favorite_sets_the_mark_and_repeating_it_changes_nothing() {
        let (_d, db) = library();
        op_add(&db, "a prompt".into(), None, None, false).unwrap();
        assert_eq!(op_favorite(&db, "a prompt", true).unwrap()["changed"], true);
        assert_eq!(op_favorite(&db, "a prompt", true).unwrap()["changed"], false);
        assert!(db.get_prompts().unwrap()[0].is_favorite);
        op_favorite(&db, "a prompt", false).unwrap();
        assert!(!db.get_prompts().unwrap()[0].is_favorite);
    }

    #[test]
    fn delete_takes_one_clear_match_and_can_be_undone() {
        let (_d, db) = library();
        op_add(&db, "Review a".into(), None, None, false).unwrap();
        op_add(&db, "Review b".into(), None, None, false).unwrap();
        assert!(op_delete(&db, "review").unwrap_err().0.contains("matches 2 prompts"));
        assert_eq!(db.get_prompts().unwrap().len(), 2, "an unclear name deletes nothing");
        let id = op_delete(&db, "review a").unwrap()["id"].as_str().unwrap().to_string();
        assert_eq!(db.get_prompts().unwrap().len(), 1);
        db.restore_deleted(&id).unwrap();
        assert_eq!(db.get_prompts().unwrap().len(), 2);
    }

    #[test]
    fn stored_text_that_uses_files_or_presses_enter_still_asks() {
        let (_d, db) = library();
        let v = op_add(&db, "send this [AUTOSUBMIT]".into(), None, None, false).unwrap();
        assert_eq!(v["asks_before_use"], true);
        assert!(!permissions::is_allowed(&db, "send this [AUTOSUBMIT]"));
        assert_eq!(op_edit(&db, "send this", Edit { text: Some("read {{file:/tmp/x}}".into()), category: None, ..Default::default() }, |_, _| Ok(())).unwrap()["asks_before_use"], true);
        let key = format!("ghp_{}", "a".repeat(36));
        let v = op_add(&db, format!("use {key}"), None, None, false).unwrap();
        assert_eq!(v["secret_kinds"].as_array().unwrap().len(), 1);
        assert_eq!(op_add(&db, "plain".into(), None, None, false).unwrap()["asks_before_use"], false);
    }

    #[test]
    fn write_options_are_checked() {
        let args = |a: &[&str]| a.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        let w = write_args("add", &args(&["-", "--category", "Coding", "--favorite"]), 1).unwrap();
        assert_eq!(w, WriteArgs { names: vec!["-".into()], category: Some("Coding".into()), favorite: true, ..Default::default() });
        assert!(write_args("edit", &args(&["--favorite"]), 1).unwrap_err().0.contains("edit does not take --favorite"));
        assert!(write_args("add", &args(&["a.md", "b.md"]), 1).unwrap_err().0.contains("does not take b.md"));
        assert!(write_args("add", &args(&["--category"]), 1).unwrap_err().0.contains("needs a value"));
        for cmd in ["add", "edit", "favorite", "delete"] {
            assert!(command_usage(cmd).starts_with(&format!("Usage: promptpro {cmd} ")), "{}", command_usage(cmd));
        }
    }

    fn given(s: &str) -> impl FnOnce() -> Result<String, CliError> + '_ {
        move || Ok(s.to_string())
    }

    fn never() -> Result<String, CliError> {
        panic!("read when it should not have been")
    }

    fn waiting(yes: bool) -> impl FnOnce() -> bool {
        move || yes
    }

    fn not_asked() -> bool {
        panic!("stdin was checked when it should not have been")
    }

    #[test]
    fn piped_text_and_clipboard_together_are_refused() {
        let e = pick_clipboard(true, true, true, never, waiting(true), never).unwrap_err().0;
        assert!(e.contains("piped in and --clipboard"), "{e}");
        // Nothing waiting on stdin (a script's /dev/null, an agent's open pipe) is not a second source,
        // and with --clipboard stdin is never read to its end.
        assert_eq!(pick_clipboard(true, true, true, never, waiting(false), given("copied")).unwrap(), Some("copied".into()));
    }

    #[test]
    fn an_empty_clipboard_is_refused_like_empty_piped_text() {
        for empty in ["", "  \n"] {
            let e = pick_clipboard(true, true, false, never, not_asked, given(empty)).unwrap_err().0;
            assert!(e.contains("the clipboard is empty"), "{e}");
        }
        assert_eq!(pick_clipboard(true, false, true, given(""), not_asked, never).unwrap(), None, "op_use then names both ways in");
    }

    #[test]
    fn piped_text_loses_one_final_line_break() {
        assert_eq!(drop_final_line_break("a\n".into()), "a");
        assert_eq!(drop_final_line_break("a\r\n".into()), "a");
        assert_eq!(drop_final_line_break("a\n\n".into()), "a\n");
        assert_eq!(drop_final_line_break("a".into()), "a");
        assert_eq!(drop_final_line_break("\n".into()), "");
        assert_eq!(pick_clipboard(true, false, true, given("piped\n"), not_asked, never).unwrap(), Some("piped".into()));
        assert_eq!(pick_clipboard(true, false, true, given("\n"), not_asked, never).unwrap(), None);
    }

    #[test]
    fn the_clipboard_is_read_only_when_the_prompt_needs_it_and_a_secret_is_never_used() {
        assert_eq!(pick_clipboard(false, true, true, never, not_asked, never).unwrap(), None);
        assert_eq!(pick_clipboard(true, false, true, given("piped"), not_asked, never).unwrap(), Some("piped".into()));
        let key = format!("ghp_{}", "a".repeat(36));
        assert_eq!(pick_clipboard(true, true, false, never, not_asked, given(&key)).unwrap(), Some("[PROTECTED_SECRET]".into()));
        let big = "a".repeat(MAX_INPUT + 1);
        assert!(pick_clipboard(true, true, false, never, not_asked, given(&big)).unwrap_err().0.contains("more than"));
    }
}

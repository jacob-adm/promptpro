//! promptpro-cli: lists, shows and fills PromptPro prompts from a terminal, a script or an agent,
//! and checks text for secrets with the app's own rules. Those commands open the library read-only.
//! `add`, `edit`, `favorite` and `delete` change it, and the app can undo what they replace or delete.
//! `promptpro-cli mcp` offers the read-only operations as MCP tools, and with --allow-write also
//! adding and editing.

use promptpro_lib::db::{Database, Prompt, PromptVersion, KEEP_DELETED_DAYS};
use promptpro_lib::permissions;
use promptpro_lib::resolver::{
    extract_variable_specs, is_sensitive_clipboard, needs_clipboard, parse_variable_spec, preview_template_context, secret_findings, VariableSpec,
};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{self, BufRead, IsTerminal, Read, Write};

/// Largest input read from stdin or a file, and largest MCP message.
const MAX_INPUT: usize = 1024 * 1024;
/// Largest value given for one blank.
const MAX_VALUE: usize = 64 * 1024;
/// Exit status when `inspect` finds a secret.
const EXIT_FINDINGS: i32 = 1;
/// Exit status for every error: bad arguments, no such prompt, a missing blank, input too large, no library.
const EXIT_ERROR: i32 = 2;

const USAGE: &str = "\
Usage: promptpro <command> [options]

Commands:
  list [--category NAME] [--search TEXT] [--favorites]
                         List the prompts in your library
  show <prompt>          Print a prompt and its blanks
  use <prompt> [--set NAME=VALUE]... [--clipboard]
                         Fill a prompt's blanks and print the result.
                         Text piped in is used as the clipboard and selection.
  inspect [FILE | -]     Check text for secrets with PromptPro's rules.
                         Exits 1 when something looks like a secret.
  add [FILE | -] [--category NAME] [--favorite]
                         Add a prompt. Its text comes from a file or is piped in.
                         Prints the new prompt's id.
  edit <prompt> [FILE | -] [--category NAME]
                         Replace a prompt's text, its category, or both.
                         With only --category the text stays as it is.
                         The app keeps the old text in the prompt's history.
  favorite <prompt> [--off]
                         Mark a prompt as a favourite, or unmark it with --off
  delete <prompt>        Delete a prompt. The app can restore it for 30 days.
  mcp [--allow-write]    Offer list, show, use and inspect as MCP tools on stdin and stdout
                         --allow-write adds tools that add and edit prompts; none deletes

Every command except mcp takes --json for one JSON object on stdout.

<prompt> is a prompt's id, the start of its id (4 or more characters),
or words from its first line.

Only add, edit, favorite and delete change the library. Set
PROMPTPRO_DB_PATH to use a library other than the app's.

Exit status: 0 success, 1 a secret was found (inspect), 2 an error.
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
                    found.iter().take(5).map(|p| format!("  {}  {}", short_id(p), truncate(&title(p), 60))).collect();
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
    search: Option<String>,
    favorites: bool,
}

fn op_list(db: &Database, f: &ListFilter) -> Result<Value, CliError> {
    let mut prompts = db.get_prompts()?;
    prompts.retain(|p| {
        f.category.as_ref().map_or(true, |c| p.category.eq_ignore_ascii_case(c))
            && f.search.as_ref().map_or(true, |q| p.text.to_lowercase().contains(&q.to_lowercase()))
            && (!f.favorites || p.is_favorite)
    });
    prompts.sort_by_key(|p| !p.is_favorite); // stable: favourites first, then the app's order
    let items: Vec<Value> = prompts
        .iter()
        .map(|p| {
            json!({
                "id": p.id,
                "title": title(p),
                "category": p.category,
                "favorite": p.is_favorite,
                "last_used": p.last_used,
                "blanks": blanks(&p.text).iter().map(|s| s.name.clone()).collect::<Vec<_>>(),
                "uses_clipboard": uses_clipboard(&p.text),
            })
        })
        .collect();
    Ok(json!({ "count": items.len(), "prompts": items }))
}

fn op_show(db: &Database, reference: &str) -> Result<Value, CliError> {
    let prompts = db.get_prompts()?;
    let p = find_prompt(&prompts, reference)?;
    Ok(json!({
        "id": p.id,
        "title": title(p),
        "category": p.category,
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
) -> Result<Value, CliError> {
    let prompts = db.get_prompts()?;
    let p = find_prompt(&prompts, reference)?;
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
    if uses_clipboard(&p.text) && clipboard.is_none() {
        return err("this prompt uses the clipboard or selection: pipe the text in, or add --clipboard");
    }
    // The clipboard text is always given, even when empty: with none, the app's resolver would
    // read the system clipboard itself.
    let clip = clipboard.unwrap_or_default();
    let queue = [clip.clone()];
    let res = preview_template_context(&p.text, &values, Some(&clip), Some(&queue), Some(db), None, None, None);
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

fn op_add(db: &Database, text: String, category: Option<&str>, favorite: bool) -> Result<Value, CliError> {
    let now = chrono::Utc::now();
    let p = Prompt {
        id: uuid::Uuid::new_v4().to_string(),
        user_id: "default".into(),
        text: checked_text(text)?,
        category: checked_category(category.unwrap_or("General"))?,
        context_id: "default".into(),
        created_at: now,
        updated_at: now,
        is_favorite: favorite,
        last_used: None,
    };
    db.create_prompt(&p)?;
    Ok(written(db, &p))
}

/// Changes a prompt's text, category, or both. `changed` is false when it already was that way.
fn op_edit(db: &Database, reference: &str, text: Option<String>, category: Option<&str>) -> Result<Value, CliError> {
    let prompts = db.get_prompts()?;
    let old = find_prompt(&prompts, reference)?;
    let mut p = old.clone();
    if let Some(t) = text {
        p.text = checked_text(t)?;
    }
    if let Some(c) = category {
        p.category = checked_category(c)?;
    }
    let changed = p != *old;
    if changed {
        p.updated_at = chrono::Utc::now();
        db.update_prompt(&p)?;
    }
    let mut v = written(db, &p);
    v["changed"] = json!(changed);
    Ok(v)
}

fn op_favorite(db: &Database, reference: &str, on: bool) -> Result<Value, CliError> {
    let prompts = db.get_prompts()?;
    let p = find_prompt(&prompts, reference)?;
    if p.is_favorite != on {
        db.toggle_favorite(&p.id)?;
    }
    Ok(json!({ "id": p.id, "title": title(p), "favorite": on, "changed": p.is_favorite != on }))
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
    let (r, what): (Box<dyn Read>, &str) = match file {
        None if io::stdin().is_terminal() => return err("give the text: name a file, or pipe it in"),
        None | Some("-") => (Box::new(io::stdin().lock()), "the input"),
        Some(path) => (Box::new(std::fs::File::open(path).map_err(|e| CliError(format!("cannot read {}: {}", path, e)))?), path),
    };
    let mut buf = Vec::new();
    r.take(MAX_INPUT as u64 + 1).read_to_end(&mut buf).map_err(|e| CliError(format!("cannot read {}: {}", what, e)))?;
    if buf.len() > MAX_INPUT {
        return err(format!("{} is larger than {}", what, size(MAX_INPUT)));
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

fn emit(v: &Value) -> Result<(), CliError> {
    let mut out = io::stdout().lock();
    serde_json::to_writer_pretty(&mut out, v)?;
    writeln!(out)?;
    Ok(())
}

fn cmd_list(args: &[String]) -> Result<i32, CliError> {
    let a = split_json_flag(args);
    let mut f = ListFilter::default();
    let mut i = 0;
    while i < a.rest.len() {
        match a.rest[i].as_str() {
            "--category" => f.category = Some(take_value(&a.rest, &mut i, "--category")?),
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
        let filtered = f.category.is_some() || f.search.is_some() || f.favorites;
        println!("{}", if filtered { "No prompts match." } else { "The library has no prompts yet." });
        return Ok(0);
    }
    let width = prompts.iter().map(|p| p["category"].as_str().unwrap_or("").chars().count()).max().unwrap_or(0).clamp(8, 20);
    println!("  {:<8}  {:<width$}  PROMPT", "ID", "CATEGORY", width = width);
    for p in &prompts {
        let star = if p["favorite"].as_bool() == Some(true) { "*" } else { " " };
        let id: String = p["id"].as_str().unwrap_or("").chars().take(8).collect();
        let cat = truncate(p["category"].as_str().unwrap_or(""), width);
        let blanks: Vec<&str> = p["blanks"].as_array().map(|b| b.iter().filter_map(Value::as_str).collect()).unwrap_or_default();
        let mut needs: Vec<&str> = blanks.clone();
        if p["uses_clipboard"].as_bool() == Some(true) {
            needs.push("clipboard");
        }
        let tail = if needs.is_empty() { String::new() } else { format!("  [{}]", needs.join(", ")) };
        println!("{} {:<8}  {:<width$}  {}{}", star, id, cat, truncate(p["title"].as_str().unwrap_or(""), 60), tail, width = width);
    }
    println!("\n{} prompt{}. * = favourite. [ ] = what to give when you use it.", prompts.len(), if prompts.len() == 1 { "" } else { "s" });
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
        return Ok(0);
    }
    println!("id        {}", v["id"].as_str().unwrap_or(""));
    println!("category  {}", v["category"].as_str().unwrap_or(""));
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
            println!("{}{}", if n == 0 { "blanks    " } else { "          " }, line);
        }
    }
    if v["uses_clipboard"].as_bool() == Some(true) {
        println!("clipboard used: pipe text in or add --clipboard");
    }
    println!("\n{}", v["text"].as_str().unwrap_or(""));
    Ok(0)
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
            "--clipboard" => from_clipboard = true,
            other => return err(format!("use does not take {}; put words with spaces in quotes", other)),
        }
        i += 1;
    }
    let db = open_library()?;
    // stdin is read only when the prompt needs it, so a script whose stdin stays open does not hang.
    let shown = op_show(&db, &reference)?;
    let needs = shown["uses_clipboard"].as_bool() == Some(true);
    let piped = !io::stdin().is_terminal();
    let system_clipboard = || match arboard::Clipboard::new().and_then(|mut c| c.get_text()) {
        Err(arboard::Error::ContentNotAvailable) => Ok(String::new()),
        r => r.map_err(|e| CliError(format!("cannot read the clipboard: {}", e))),
    };
    let clipboard = pick_clipboard(needs, from_clipboard, piped, read_stdin, text_waiting_on_stdin, system_clipboard)?;
    let v = op_use(&db, &reference, &values, clipboard)?;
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
            eprintln!("promptpro: note: {} is empty, in place of its default {}", name, default);
        }
    }
    for (key, verb) in [("files_not_read", "read"), ("files_not_written", "written")] {
        for f in v[key].as_array().into_iter().flatten().filter_map(Value::as_str) {
            eprintln!("promptpro: note: {} was not {}; the CLI touches no file", f, verb);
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
}

fn write_args(cmd: &str, rest: &[String], max_names: usize) -> Result<WriteArgs, CliError> {
    let mut w = WriteArgs::default();
    let mut i = 0;
    while i < rest.len() {
        match rest[i].as_str() {
            "--category" => w.category = Some(take_value(rest, &mut i, "--category")?),
            "--favorite" | "--favourite" if cmd == "add" => w.favorite = true,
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
        eprintln!("promptpro: note: this prompt uses files or presses Enter by itself; the app asks before it does so");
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
    let v = op_add(&db, read_to_store(w.names.first().map(String::as_str))?, w.category.as_deref(), w.favorite)?;
    if a.json { emit(&v)? } else { println!("{}", v["id"].as_str().unwrap_or("")) }
    note_written(&v);
    Ok(0)
}

fn cmd_edit(args: &[String]) -> Result<i32, CliError> {
    let a = split_json_flag(args);
    let reference = one_reference(&a.rest, "edit")?;
    let w = write_args("edit", &a.rest[1..], 1)?;
    let db = open_library_to_write()?;
    find_prompt(&db.get_prompts()?, &reference)?; // a wrong name is reported before text is waited for
    // --category alone changes only the category: stdin is not read, so a script's open stdin cannot hang it.
    let text = if w.names.is_empty() && w.category.is_some() { None } else { Some(read_to_store(w.names.first().map(String::as_str))?) };
    let v = op_edit(&db, &reference, text, w.category.as_deref())?;
    let name = v["title"].as_str().unwrap_or("");
    if a.json {
        emit(&v)?;
    } else if v["changed"].as_bool() == Some(true) {
        println!("Changed: {}", truncate(name, 60));
    } else {
        println!("Nothing to change: {}", truncate(name, 60));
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
        println!("{}: {}", if on { "Favourite" } else { "Not a favourite" }, truncate(v["title"].as_str().unwrap_or(""), 60));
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
        println!("Deleted: {}", truncate(v["title"].as_str().unwrap_or(""), 60));
        println!("The app can restore it for {} days: Prompts, Recently deleted.", KEEP_DELETED_DAYS);
    }
    Ok(0)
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
    /// Started with --allow-write: the tools that add and edit are offered.
    allow_write: bool,
    /// The text this run last gave each prompt, by id.
    wrote: HashMap<String, String>,
}

impl Session {
    fn add(&mut self, db: &Database, text: String, category: Option<&str>) -> Result<Value, CliError> {
        let added = op_add(db, text, category, false)?;
        self.remember(db, &added)?;
        Ok(added)
    }

    /// Edits a prompt. A text this run did not write is first saved as a version of its own: the
    /// automatic history keeps a limited number, which repeated edits would use up.
    fn edit(&mut self, db: &Database, reference: &str, text: Option<String>, category: Option<&str>) -> Result<Value, CliError> {
        let text = text.map(checked_text).transpose()?;
        let category = category.map(checked_category).transpose()?;
        if text.is_none() && category.is_none() {
            return err("give the new text or category");
        }
        let prompts = db.get_prompts()?;
        let old = find_prompt(&prompts, reference)?;
        if text.as_ref().is_some_and(|t| *t != old.text) && self.wrote.get(&old.id) != Some(&old.text) {
            let kept = db.get_prompt_versions(&old.id)?.iter().any(|v| v.content == old.text && !v.id.starts_with("auto-"));
            if !kept {
                db.create_prompt_version(&PromptVersion {
                    id: uuid::Uuid::new_v4().to_string(),
                    prompt_id: old.id.clone(),
                    version_number: db.get_latest_version_number(&old.id)? + 1,
                    content: old.text.clone(),
                    notes: Some("Before an agent changed it".into()),
                    timestamp: chrono::Utc::now(),
                })?;
            }
        }
        let edited = op_edit(db, &old.id, text, category.as_deref())?;
        self.remember(db, &edited)?;
        Ok(edited)
    }

    fn remember(&mut self, db: &Database, written: &Value) -> Result<(), CliError> {
        if let Some(p) = db.get_prompts()?.into_iter().find(|p| written["id"] == p.id) {
            self.wrote.insert(p.id, p.text);
        }
        Ok(())
    }
}

fn mcp_tools(allow_write: bool) -> Value {
    let mut tools = json!([
        {
            "name": "list_prompts",
            "description": "List the prompts in the user's PromptPro library: id, first line, category, favourite and the names of the blanks to fill.",
            "inputSchema": { "type": "object", "properties": {
                "category": { "type": "string", "description": "Only this category" },
                "search": { "type": "string", "description": "Only prompts whose text contains this" },
                "favorites": { "type": "boolean", "description": "Only favourites" }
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
                "clipboard": { "type": "string", "description": "Text for the prompt's clipboard and selection" }
            }, "required": ["prompt"], "additionalProperties": false }
        },
        {
            "name": "inspect_text",
            "description": "Check text for secrets (API keys, tokens, private keys, passwords, card numbers) with PromptPro's rules. Returns the kind and line of each, never the secret.",
            "inputSchema": { "type": "object", "properties": {
                "text": { "type": "string" }
            }, "required": ["text"], "additionalProperties": false }
        }
    ]);
    if let (true, Some(list)) = (allow_write, tools.as_array_mut()) {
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
            "description": "Replace one prompt's text, its category, or both. The old text stays in the prompt's history, where the user can restore it.",
            "inputSchema": { "type": "object", "properties": {
                "prompt": { "type": "string", "description": "The prompt's id, the start of its id, or words from its first line" },
                "text": { "type": "string", "description": "The new full text; it replaces the old text" },
                "category": { "type": "string", "description": "The new category" }
            }, "required": ["prompt"], "additionalProperties": false }
        }));
    }
    tools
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
            session.edit(&open_library_to_write()?, &reference, str_arg(args, "text"), str_arg(args, "category").as_deref())
        }
        "list_prompts" => op_list(
            &open_library()?,
            &ListFilter {
                category: str_arg(args, "category"),
                search: str_arg(args, "search"),
                favorites: args.get("favorites").and_then(Value::as_bool).unwrap_or(false),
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
            let db = open_library()?;
            // op_use's own message is for the terminal (pipe text or --clipboard); a tool caller passes an argument.
            if clipboard.is_none() && op_show(&db, &reference)?["uses_clipboard"].as_bool() == Some(true) {
                return err("this prompt uses the clipboard or selection: pass its text in the clipboard argument");
            }
            op_use(&db, &reference, &values, clipboard)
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
    let filled = op_use(db, &p.id, &values, clipboard)?;
    Ok(json!({
        "description": title(p),
        "messages": [{ "role": "user", "content": { "type": "text", "text": filled["text"] } }]
    }))
}

/// Checks a tool call's arguments against the tool's own inputSchema, so a mistyped one is refused
/// instead of ignored. An optional argument sent as null counts as not given.
fn check_arguments(tool: &str, args: &Value) -> Result<(), String> {
    let tools = mcp_tools(true);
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
            Some("boolean") if !value.is_boolean() => return Err(format!("{name} must be true or false")),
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

/// Answers one JSON-RPC message; None for a notification.
fn mcp_handle(line: &str, session: &mut Session) -> Option<Value> {
    let msg: Value = match serde_json::from_str(line) {
        Ok(v) => v,
        Err(e) => return Some(json!({"jsonrpc": "2.0", "id": null, "error": {"code": -32700, "message": format!("parse error: {}", e)}})),
    };
    if !msg.is_object() || (msg.get("id").is_some() && ["method", "result", "error"].iter().all(|k| msg.get(k).is_none())) {
        let id = msg.get("id").cloned().unwrap_or(Value::Null);
        return Some(json!({"jsonrpc": "2.0", "id": id, "error": {"code": -32600, "message": "not a JSON-RPC request"}}));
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
                    "The user's PromptPro prompt library. You can read it, add prompts and edit them; you cannot delete any. Change a prompt only when the user asks for it. No file is read or written, and the clipboard is never read."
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
            if let Err(m) = check_arguments(name, &args) {
                return Some(json!({"jsonrpc": "2.0", "id": id, "error": {"code": -32602, "message": m}}));
            }
            match mcp_call(name, &args, session) {
                Ok(v) => json!({ "content": [{ "type": "text", "text": v.to_string() }], "structuredContent": v, "isError": false }),
                Err(CliError(m)) => {
                    let m = m.replace(LIST_HINT, "Call list_prompts to see the prompts.");
                    json!({ "content": [{ "type": "text", "text": m }], "isError": true })
                }
            }
        }
        _ => return Some(json!({"jsonrpc": "2.0", "id": id, "error": {"code": -32601, "message": format!("method not found: {}", method)}})),
    };
    Some(json!({"jsonrpc": "2.0", "id": id, "result": result}))
}

fn cmd_mcp(args: &[String]) -> Result<i32, CliError> {
    let allow_write = match args {
        [] => false,
        [a] if a == "--allow-write" => true,
        _ => return err("mcp takes only --allow-write"),
    };
    let mut session = Session { allow_write, ..Default::default() };
    let stdin = io::stdin().lock();
    let mut out = io::stdout().lock();
    let mut reader = stdin.take(u64::MAX);
    let mut line = Vec::new();
    loop {
        line.clear();
        // Read one line, but never hold more than MAX_INPUT bytes of it.
        let n = (&mut reader).take(MAX_INPUT as u64 + 1).read_until(b'\n', &mut line)?;
        if n == 0 {
            return Ok(0);
        }
        let reply = if line.len() > MAX_INPUT && !line.ends_with(b"\n") {
            // Skip the rest of the oversized message.
            let mut sink = Vec::new();
            reader.read_until(b'\n', &mut sink)?;
            Some(json!({"jsonrpc": "2.0", "id": null, "error": {"code": -32600, "message": format!("message larger than {}", size(MAX_INPUT))}}))
        } else {
            let text = String::from_utf8_lossy(&line);
            if text.trim().is_empty() {
                continue;
            }
            mcp_handle(text.trim(), &mut session)
        };
        if let Some(r) = reply {
            writeln!(out, "{}", r)?;
            out.flush()?;
        }
    }
}

// ---------- main ----------

const HELP_COMMANDS: [&str; 9] = ["list", "show", "use", "inspect", "add", "edit", "favorite", "delete", "mcp"];

/// Whether -h or --help is one of the arguments, and not the value of an option such as --set.
fn asks_for_help(rest: &[String]) -> bool {
    rest.iter().enumerate().any(|(i, a)| {
        (a == "-h" || a == "--help") && !(i > 0 && ["--set", "--category", "--search"].contains(&rest[i - 1].as_str()))
    })
}

/// One command's part of USAGE: its synopsis, what it does, and the --json note where it applies.
fn command_usage(cmd: &str) -> String {
    let mut lines = USAGE.lines().skip_while(|l| !l.trim_start().starts_with(&format!("{} ", cmd)));
    let first = lines.next().unwrap_or("").trim();
    let (synopsis, said) = first.split_once("  ").map(|(a, b)| (a, b.trim())).unwrap_or((first, ""));
    let mut text: Vec<&str> = Vec::new();
    if !said.is_empty() {
        text.push(said);
    }
    text.extend(lines.take_while(|l| l.starts_with("                         ")).map(str::trim));
    let json = if cmd == "mcp" { "" } else { "\nAdd --json for one JSON object on stdout.\n" };
    format!("Usage: promptpro {}\n\n{}\n{}", synopsis, text.join("\n"), json)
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
        "favorite" | "favourite" => cmd_favorite(rest),
        "delete" => cmd_delete(rest),
        "mcp" => cmd_mcp(rest),
        other => err(format!("unknown command {}. Run `promptpro --help`.", other)),
    }
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let code = match run(&args) {
        Ok(c) => c,
        Err(CliError(m)) => {
            eprintln!("promptpro: {}", m);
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
        assert_eq!(names, vec!["list_prompts", "show_prompt", "use_prompt", "inspect_text"]);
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
        op_add(&db, r#"Report for [DATE FORMAT="%Q"]"#.into(), None, false).unwrap();
        let e = op_use(&db, "report", &HashMap::new(), None).unwrap_err().0;
        assert!(e.contains(r#"[DATE FORMAT="%Q"]"#), "{e}");
        let name = prompt_names(&db.get_prompts().unwrap()).remove(0);
        assert!(op_get_prompt(&db, &name, &json!({})).unwrap_err().0.contains("%Q"));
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
        assert_eq!(check_arguments("list_prompts", &json!({"category": null, "favorites": null})), Ok(()));
        assert_eq!(check_arguments("use_prompt", &json!({"prompt": "x", "values": {"a": "b"}, "clipboard": ""})), Ok(()));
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
            "Usage: promptpro use <prompt> [--set NAME=VALUE]... [--clipboard]\n\nFill a prompt's blanks and print the result.\nText piped in is used as the clipboard and selection.\n\nAdd --json for one JSON object on stdout.\n"
        );
        assert_eq!(command_usage("show"), "Usage: promptpro show <prompt>\n\nPrint a prompt and its blanks\n\nAdd --json for one JSON object on stdout.\n");
        assert!(command_usage("list").starts_with("Usage: promptpro list [--category NAME] [--search TEXT] [--favorites]\n\nList the prompts"));
        assert!(command_usage("mcp").starts_with("Usage: promptpro mcp [--allow-write]\n\nOffer list, show, use and inspect") && !command_usage("mcp").contains("--json"));
        assert!(command_usage("inspect").contains("Exits 1 when something looks like a secret."));
    }

    fn library() -> (tempfile::TempDir, Database) {
        let dir = tempfile::tempdir().unwrap();
        let db = Database::from_path(dir.path().join("t.db")).unwrap();
        (dir, db)
    }

    #[test]
    fn a_prompt_is_added_as_typed_without_its_final_line_break() {
        let (_d, db) = library();
        let v = op_add(&db, "Review {{topic}}\n\nin detail\n".into(), Some(" Coding "), true).unwrap();
        let p = db.get_prompts().unwrap().remove(0);
        assert_eq!((v["id"].as_str().unwrap(), v["title"].as_str().unwrap()), (p.id.as_str(), "Review {{topic}}"));
        assert_eq!((p.text.as_str(), p.category.as_str(), p.is_favorite), ("Review {{topic}}\n\nin detail", "Coding", true));
        assert_eq!(op_add(&db, "plain".into(), None, false).unwrap()["category"], "General");
    }

    #[test]
    fn blank_or_binary_text_and_bad_categories_change_nothing() {
        let (_d, db) = library();
        for bad in ["", "\n", "  \n ", "a\0b"] {
            assert!(op_add(&db, bad.into(), None, false).unwrap_err().0.contains("nothing was changed"), "{bad:?}");
        }
        assert!(op_add(&db, "ok".into(), Some("two\nlines"), false).is_err());
        assert!(op_add(&db, "ok".into(), Some("  "), false).is_err());
        assert!(db.get_prompts().unwrap().is_empty());
        op_add(&db, "keep me".into(), None, false).unwrap();
        assert!(op_edit(&db, "keep me", Some("\n".into()), None).is_err());
        assert_eq!(db.get_prompts().unwrap()[0].text, "keep me");
    }

    #[test]
    fn an_edit_keeps_the_old_text_and_says_when_nothing_changed() {
        let (_d, db) = library();
        let id = op_add(&db, "first".into(), Some("Writing"), true).unwrap()["id"].as_str().unwrap().to_string();
        assert_eq!(op_edit(&db, "first", Some("second\n".into()), None).unwrap()["changed"], true);
        let p = db.get_prompts().unwrap().remove(0);
        assert_eq!((p.text.as_str(), p.category.as_str(), p.is_favorite), ("second", "Writing", true));
        assert_eq!(db.get_prompt_versions(&id).unwrap()[0].content, "first");

        assert_eq!(op_edit(&db, "second", Some("second".into()), None).unwrap()["changed"], false);
        assert_eq!(db.get_prompts().unwrap()[0].updated_at, p.updated_at, "an unchanged prompt is not touched");
        op_edit(&db, "second", None, Some("Coding")).unwrap();
        let p = db.get_prompts().unwrap().remove(0);
        assert_eq!((p.text.as_str(), p.category.as_str()), ("second", "Coding"));
        assert!(op_edit(&db, "no such prompt", Some("x".into()), None).is_err());
    }

    #[test]
    fn favorite_sets_the_mark_and_repeating_it_changes_nothing() {
        let (_d, db) = library();
        op_add(&db, "a prompt".into(), None, false).unwrap();
        assert_eq!(op_favorite(&db, "a prompt", true).unwrap()["changed"], true);
        assert_eq!(op_favorite(&db, "a prompt", true).unwrap()["changed"], false);
        assert!(db.get_prompts().unwrap()[0].is_favorite);
        op_favorite(&db, "a prompt", false).unwrap();
        assert!(!db.get_prompts().unwrap()[0].is_favorite);
    }

    #[test]
    fn delete_takes_one_clear_match_and_can_be_undone() {
        let (_d, db) = library();
        op_add(&db, "Review a".into(), None, false).unwrap();
        op_add(&db, "Review b".into(), None, false).unwrap();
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
        let v = op_add(&db, "send this [AUTOSUBMIT]".into(), None, false).unwrap();
        assert_eq!(v["asks_before_use"], true);
        assert!(!permissions::is_allowed(&db, "send this [AUTOSUBMIT]"));
        assert_eq!(op_edit(&db, "send this", Some("read {{file:/tmp/x}}".into()), None).unwrap()["asks_before_use"], true);
        let key = format!("ghp_{}", "a".repeat(36));
        let v = op_add(&db, format!("use {key}"), None, false).unwrap();
        assert_eq!(v["secret_kinds"].as_array().unwrap().len(), 1);
        assert_eq!(op_add(&db, "plain".into(), None, false).unwrap()["asks_before_use"], false);
    }

    #[test]
    fn write_options_are_checked() {
        let args = |a: &[&str]| a.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        let w = write_args("add", &args(&["-", "--category", "Coding", "--favorite"]), 1).unwrap();
        assert_eq!(w, WriteArgs { names: vec!["-".into()], category: Some("Coding".into()), favorite: true });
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

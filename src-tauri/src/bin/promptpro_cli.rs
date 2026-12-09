//! promptpro-cli: lists, shows and fills PromptPro prompts from a terminal, a script or an agent,
//! and checks text for secrets with the app's own rules. It opens the library read-only and never
//! writes to it. The same operations are offered as MCP tools by `promptpro-cli mcp`.

use promptpro_lib::db::{Database, Prompt};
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
  mcp                    Offer these operations as MCP tools on stdin and stdout

Every command except mcp takes --json for one JSON object on stdout.

<prompt> is a prompt's id, the start of its id (4 or more characters),
or words from its first line.

The library is read-only here: nothing is ever written to it. Set
PROMPTPRO_DB_PATH to read a library other than the app's.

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

fn mcp_tools() -> Value {
    json!([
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
    ])
}

fn str_arg(args: &Value, key: &str) -> Option<String> {
    args.get(key).and_then(Value::as_str).map(str::to_string)
}

fn mcp_call(name: &str, args: &Value) -> Result<Value, CliError> {
    match name {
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

/// Answers one JSON-RPC message; None for a notification.
fn mcp_handle(line: &str) -> Option<Value> {
    let msg: Value = match serde_json::from_str(line) {
        Ok(v) => v,
        Err(e) => return Some(json!({"jsonrpc": "2.0", "id": null, "error": {"code": -32700, "message": format!("parse error: {}", e)}})),
    };
    let id = msg.get("id").cloned()?; // no id: a notification, never answered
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
                "instructions": "Read-only access to the user's PromptPro prompt library. Nothing is written to the library, no file is read or written, and the clipboard is never read."
            })
        }
        "ping" => json!({}),
        "tools/list" => json!({ "tools": mcp_tools() }),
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
            let args = params.get("arguments").cloned().unwrap_or_else(|| json!({}));
            if !mcp_tools().as_array().into_iter().flatten().any(|t| t["name"] == name) {
                return Some(json!({"jsonrpc": "2.0", "id": id, "error": {"code": -32602, "message": format!("unknown tool: {}", name)}}));
            }
            match mcp_call(name, &args) {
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
    if !args.is_empty() {
        return err("mcp takes no options");
    }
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
            mcp_handle(text.trim())
        };
        if let Some(r) = reply {
            writeln!(out, "{}", r)?;
            out.flush()?;
        }
    }
}

// ---------- main ----------

const HELP_COMMANDS: [&str; 5] = ["list", "show", "use", "inspect", "mcp"];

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
        assert!(command_usage("mcp").starts_with("Usage: promptpro mcp\n\nOffer these operations") && !command_usage("mcp").contains("--json"));
        assert!(command_usage("inspect").contains("Exits 1 when something looks like a secret."));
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

//! Runs the built promptpro-cli program against a library made with the app's own code, and checks
//! its output, its exit status and that the library file is left exactly as it was.

use chrono::Utc;
use promptpro_lib::db::{Database, Prompt};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Output, Stdio};

const BIN: &str = env!("CARGO_BIN_EXE_promptpro-cli");

fn prompt(id: &str, text: &str, category: &str, favorite: bool) -> Prompt {
    Prompt {
        id: id.into(),
        user_id: "demo".into(),
        text: text.into(),
        category: category.into(),
        context_id: "default".into(),
        created_at: Utc::now(),
        updated_at: Utc::now(),
        is_favorite: favorite,
        last_used: None,
    }
}

/// A made-up library: no prompt here belongs to anyone.
fn make_library(dir: &Path) -> PathBuf {
    let path = dir.join("promptpro.db");
    let db = Database::from_path(path.clone()).unwrap();
    for p in [
        prompt("6f1c2a90-review", "Review this pull request\nFocus on {{focus:correctness|security|style}}.\nKeep it under {{words=200}} words.", "Code", true),
        prompt("8d43e7b1-commit", "Write a commit message for this change:\n{{clipboard}}", "Code", false),
        prompt("2b9a5c07-email", "Reply to {{name}} about {{topic}} in a {{tone:friendly|formal}} tone.", "Writing", false),
        prompt("c7e01f3d-signoff", "Thanks,\nThe Demo Team", "Snippets", false),
        prompt("4a7d9e22-letter", "Draft a short note.\n{{include:c7e01f3d-signoff}}", "Writing", false),
        prompt("9e5b0c11-files", "Summarise the notes\n{{file:/etc/hosts}} [TOTEXTFILE=\"/tmp/promptpro-cli-should-not-exist.txt\"]", "Code", false),
    ] {
        db.create_prompt(&p).unwrap();
    }
    drop(db);
    path
}

fn hash(path: &Path) -> Vec<u8> {
    Sha256::digest(std::fs::read(path).unwrap()).to_vec()
}

struct Lib {
    _dir: tempfile::TempDir,
    path: PathBuf,
    before: Option<Vec<u8>>,
}

impl Lib {
    fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let path = make_library(dir.path());
        let before = hash(&path);
        Lib { _dir: dir, path, before: Some(before) }
    }

    /// A library the test means to change.
    fn to_write() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let path = make_library(dir.path());
        Lib { _dir: dir, path, before: None }
    }

    fn run(&self, args: &[&str], stdin: Option<&str>) -> Output {
        run_with(Some(&self.path), args, stdin)
    }
}

impl Drop for Lib {
    fn drop(&mut self) {
        if let (false, Some(before)) = (std::thread::panicking(), &self.before) {
            assert_eq!(&hash(&self.path), before, "the library file changed");
            let names: Vec<String> = std::fs::read_dir(self._dir.path()).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect();
            assert_eq!(names, vec!["promptpro.db".to_string()], "files were added next to the library");
        }
    }
}

fn run_with(db: Option<&Path>, args: &[&str], stdin: Option<&str>) -> Output {
    let mut cmd = Command::new(BIN);
    cmd.args(args).stdin(if stdin.is_some() { Stdio::piped() } else { Stdio::null() }).stdout(Stdio::piped()).stderr(Stdio::piped());
    match db {
        Some(p) => cmd.env("PROMPTPRO_DB_PATH", p),
        None => cmd.env_remove("PROMPTPRO_DB_PATH"),
    };
    let mut child = cmd.spawn().unwrap();
    if let Some(s) = stdin {
        child.stdin.take().unwrap().write_all(s.as_bytes()).unwrap();
    }
    child.wait_with_output().unwrap()
}

fn out(o: &Output) -> String {
    String::from_utf8_lossy(&o.stdout).into_owned()
}
fn errs(o: &Output) -> String {
    String::from_utf8_lossy(&o.stderr).into_owned()
}
fn code(o: &Output) -> i32 {
    o.status.code().unwrap()
}
fn json_out(o: &Output) -> Value {
    serde_json::from_slice(&o.stdout).unwrap_or_else(|e| panic!("not JSON ({e}): {}", out(o)))
}

// ---------- list ----------

#[test]
fn list_shows_every_prompt_with_favourites_first_and_their_blanks() {
    let lib = Lib::new();
    let o = lib.run(&["list"], None);
    assert_eq!(code(&o), 0, "{}", errs(&o));
    let text = out(&o);
    let lines: Vec<&str> = text.lines().collect();
    assert!(lines[0].contains("ID") && lines[0].contains("CATEGORY"), "{text}");
    assert!(lines[1].starts_with("* 6f1c2a90"), "favourite not first: {text}");
    assert!(lines[1].contains("[focus, words]"), "{text}");
    assert!(text.contains("[name, topic, tone]"), "{text}");
    assert!(text.contains("Write a commit message for this change:  [clipboard]"), "{text}");
    assert!(text.contains("6 prompts."), "{text}");
}

#[test]
fn list_filters_by_category_search_and_favourites_in_text_and_json() {
    let lib = Lib::new();
    let v = json_out(&lib.run(&["list", "--category", "writing", "--json"], None));
    assert_eq!(v["count"], 2);
    let v = json_out(&lib.run(&["list", "--search", "COMMIT", "--json"], None));
    assert_eq!(v["count"], 1);
    assert_eq!(v["prompts"][0]["id"], "8d43e7b1-commit");
    assert_eq!(v["prompts"][0]["title"], "Write a commit message for this change:");
    let v = json_out(&lib.run(&["list", "--favorites", "--json"], None));
    assert_eq!(v["count"], 1);
    let o = lib.run(&["list", "--search", "zzz-nothing"], None);
    assert_eq!((code(&o), out(&o).trim()), (0, "No prompts match."));
}

#[test]
fn list_refuses_an_unknown_option_and_a_missing_value() {
    let lib = Lib::new();
    let o = lib.run(&["list", "--colour"], None);
    assert_eq!(code(&o), 2);
    assert!(errs(&o).contains("list does not take --colour"));
    let o = lib.run(&["list", "--category"], None);
    assert_eq!(code(&o), 2);
    assert!(errs(&o).contains("--category needs a value"));
}

// ---------- show ----------

#[test]
fn show_prints_the_text_and_each_blank_with_its_default_and_choices() {
    let lib = Lib::new();
    let o = lib.run(&["show", "pull request"], None);
    assert_eq!(code(&o), 0, "{}", errs(&o));
    let t = out(&o);
    assert!(t.contains("id        6f1c2a90-review"), "{t}");
    assert!(t.contains("focus (one of: correctness, security, style)"), "{t}");
    assert!(t.contains("words (default: 200)"), "{t}");
    assert!(t.ends_with("Keep it under {{words=200}} words.\n"), "{t}");
    let v = json_out(&lib.run(&["show", "8d43", "--json"], None));
    assert_eq!(v["uses_clipboard"], true);
    assert_eq!(v["blanks"], json!([]));
}

#[test]
fn show_names_the_candidates_when_a_reference_is_ambiguous_and_fails_when_unknown() {
    let lib = Lib::new();
    // "re" is in "Review this pull request" and "Reply to …".
    let o = lib.run(&["show", "re"], None);
    assert_eq!(code(&o), 2);
    let e = errs(&o);
    assert!(e.contains("matches 2 prompts") && e.contains("6f1c2a90") && e.contains("Reply to"), "{e}");
    let o = lib.run(&["show", "no such prompt"], None);
    assert_eq!(code(&o), 2);
    assert!(errs(&o).contains("no prompt matches 'no such prompt'"));
    let o = lib.run(&["show"], None);
    assert_eq!(code(&o), 2);
    let o = lib.run(&["show", "two", "words"], None);
    assert_eq!(code(&o), 2);
    assert!(errs(&o).contains("put words with spaces in quotes"));
}

// ---------- use ----------

#[test]
fn use_fills_the_blanks_and_prints_exactly_the_result() {
    let lib = Lib::new();
    let o = lib.run(&["use", "reply to", "--set", "name=Sam", "--set", "topic=the launch", "--set", "tone=formal"], None);
    assert_eq!(code(&o), 0, "{}", errs(&o));
    assert_eq!(out(&o), "Reply to Sam about the launch in a formal tone.");
    assert_eq!(errs(&o), "");
}

#[test]
fn use_keeps_a_default_unless_a_value_is_given() {
    let lib = Lib::new();
    let o = lib.run(&["use", "6f1c", "--set", "focus=security"], None);
    assert_eq!(out(&o), "Review this pull request\nFocus on security.\nKeep it under 200 words.");
    let o = lib.run(&["use", "6f1c", "--set", "focus=style", "--set", "words=50"], None);
    assert!(out(&o).ends_with("Keep it under 50 words."), "{}", out(&o));
}

#[test]
fn use_notes_an_empty_value_that_replaces_a_default() {
    let lib = Lib::new();
    let o = lib.run(&["use", "6f1c", "--set", "focus=style", "--set", "words="], None);
    assert_eq!(code(&o), 0, "{}", errs(&o));
    assert_eq!(out(&o), "Review this pull request\nFocus on style.\nKeep it under  words.");
    assert!(errs(&o).contains("note: words is empty, in place of its default 200"), "{}", errs(&o));
    let o = lib.run(&["use", "6f1c", "--set", "focus=style"], None);
    assert_eq!(errs(&o), "", "no note when the default is kept");
}

#[test]
fn use_refuses_a_missing_blank_an_unknown_blank_and_a_value_outside_the_choices() {
    let lib = Lib::new();
    let o = lib.run(&["use", "reply to", "--set", "name=Sam"], None);
    assert_eq!(code(&o), 2);
    assert!(errs(&o).contains("missing a value for topic, tone"), "{}", errs(&o));
    assert_eq!(out(&o), "", "nothing is printed on a failure");
    let o = lib.run(&["use", "reply to", "--set", "nmae=Sam"], None);
    assert_eq!(code(&o), 2);
    assert!(errs(&o).contains("no blank named nmae; its blanks are name, topic, tone"), "{}", errs(&o));
    let o = lib.run(&["use", "6f1c", "--set", "focus=speed"], None);
    assert_eq!(code(&o), 2);
    assert!(errs(&o).contains("focus must be one of: correctness, security, style"), "{}", errs(&o));
    // A choice matches regardless of case, and is filled in as the prompt writes it.
    let o = lib.run(&["use", "6f1c", "--set", "focus=Security"], None);
    assert_eq!(code(&o), 0, "{}", errs(&o));
    assert_eq!(out(&o), "Review this pull request\nFocus on security.\nKeep it under 200 words.");
    let o = lib.run(&["use", "reply to", "--set", "name=Sam", "--set", "name=Ann", "--set", "topic=t", "--set", "tone=formal"], None);
    assert_eq!(code(&o), 2);
    assert!(errs(&o).contains("name is given twice with --set"), "{}", errs(&o));
    assert_eq!(out(&o), "");
    let o = lib.run(&["use", "6f1c", "--set", "focus"], None);
    assert!(errs(&o).contains("--set needs NAME=VALUE"));
    // Windows caps a whole command line at 32,767 characters, below this limit, so it cannot be reached there.
    if cfg!(not(windows)) {
        let big = format!("name={}", "x".repeat(64 * 1024 + 1));
        let o = lib.run(&["use", "reply to", "--set", &big, "--set", "topic=t", "--set", "tone=formal"], None);
        assert_eq!(code(&o), 2);
        assert!(errs(&o).contains("longer than 64 KiB"));
    }
}

#[test]
fn use_takes_piped_text_as_the_clipboard() {
    let lib = Lib::new();
    // One final line break of piped text is dropped, as `echo` adds one; a second one is kept.
    let o = lib.run(&["use", "commit message"], Some("fix: handle an empty inbox\n"));
    assert_eq!(code(&o), 0, "{}", errs(&o));
    assert_eq!(out(&o), "Write a commit message for this change:\nfix: handle an empty inbox");
    let o = lib.run(&["use", "commit message"], Some("fix: handle an empty inbox\r\n\r\n"));
    assert_eq!(out(&o), "Write a commit message for this change:\nfix: handle an empty inbox\r\n");
    for empty in [None, Some(""), Some("\n")] {
        let o = lib.run(&["use", "commit message"], empty);
        assert_eq!(code(&o), 2, "{empty:?}");
        assert!(errs(&o).contains("uses the clipboard"), "{}", errs(&o));
    }
}

#[test]
fn use_refuses_piped_text_together_with_clipboard_before_reading_the_clipboard() {
    let lib = Lib::new();
    let o = lib.run(&["use", "commit message", "--clipboard"], Some("piped words\n"));
    assert_eq!(code(&o), 2);
    assert!(errs(&o).contains("piped in and --clipboard"), "{}", errs(&o));
    assert_eq!(out(&o), "");
}

#[test]
fn use_with_clipboard_does_not_wait_on_a_stdin_that_stays_open() {
    let lib = Lib::new();
    let mut child = Command::new(BIN)
        .args(["use", "commit message", "--clipboard"])
        .env("PROMPTPRO_DB_PATH", &lib.path)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    // stdin is held open with nothing written, as an agent's or a script's can be.
    let _open = child.stdin.take();
    let start = std::time::Instant::now();
    while child.try_wait().unwrap().is_none() {
        if start.elapsed() > std::time::Duration::from_secs(10) {
            child.kill().unwrap();
            panic!("use --clipboard waited on stdin");
        }
        std::thread::sleep(std::time::Duration::from_millis(50));
    }
    // It reads the system clipboard (or says it cannot); it never says text was piped in.
    let o = child.wait_with_output().unwrap();
    assert!(!errs(&o).contains("piped in"), "{}", errs(&o));
}

#[test]
fn use_refuses_piped_text_over_one_mebibyte() {
    let lib = Lib::new();
    let big = "a".repeat(1024 * 1024 + 1);
    let o = lib.run(&["use", "commit message"], Some(&big));
    assert_eq!(code(&o), 2);
    assert!(errs(&o).contains("larger than 1 MiB"));
}

#[test]
fn use_includes_other_prompts() {
    let lib = Lib::new();
    let o = lib.run(&["use", "short note"], None);
    assert_eq!(out(&o), "Draft a short note.\nThanks,\nThe Demo Team");
}

#[test]
fn use_never_reads_or_writes_a_file_and_says_so() {
    let lib = Lib::new();
    let target = Path::new("/tmp/promptpro-cli-should-not-exist.txt");
    let _ = std::fs::remove_file(target);
    let o = lib.run(&["use", "summarise", "--json"], None);
    assert_eq!(code(&o), 0, "{}", errs(&o));
    let v = json_out(&o);
    assert!(v["text"].as_str().unwrap().contains("[file: /etc/hosts]"), "{v}");
    assert!(!v["text"].as_str().unwrap().contains("localhost"), "the file was read: {v}");
    assert_eq!(v["files_not_read"], json!(["/etc/hosts"]));
    assert!(errs(&o).contains("/etc/hosts was not read"), "{}", errs(&o));
    assert!(errs(&o).contains("was not written"), "{}", errs(&o));
    assert!(!target.exists(), "a file was written");
}

#[test]
fn use_warns_when_the_result_contains_a_secret() {
    let lib = Lib::new();
    let key = format!("sk-ant-api03-{}", "B".repeat(40));
    let o = lib.run(&["use", "commit message", "--json"], Some(&key));
    assert_eq!(code(&o), 0);
    let v = json_out(&o);
    assert_eq!(v["contains_secret"], true);
    assert_eq!(v["secret_kinds"][0], "Anthropic API Key");
    assert!(errs(&o).contains("looks like it contains a secret (Anthropic API Key"), "{}", errs(&o));
}

// ---------- inspect ----------

#[test]
fn inspect_exits_one_on_a_secret_and_names_its_kind_and_line_without_printing_it() {
    let key = format!("ghp_{}", "C".repeat(36));
    let o = run_with(None, &["inspect"], Some(&format!("deploy notes\n\ntoken: {}\n", key)));
    assert_eq!(code(&o), 1, "{}", errs(&o));
    assert!(out(&o).contains("Looks like a secret: GitHub Token on line 3"), "{}", out(&o));
    assert!(!out(&o).contains(&key) && !errs(&o).contains(&key), "the secret was printed");
    let v = json_out(&run_with(None, &["inspect", "--json"], Some(&key)));
    assert_eq!(v["secrets_found"], true);
}

#[test]
fn inspect_names_every_secret_once_with_its_own_line() {
    let o = run_with(None, &["inspect"], Some("password=hunter2\nx\npassword=swordfish9\n"));
    assert_eq!(code(&o), 1);
    assert_eq!(out(&o), "Looks like a secret: Password Assignment on line 1\nLooks like a secret: Password Assignment on line 3\n");
    let text = format!("deploy notes\ntoken: ghp_{}\npassword=hunter2\n", "a".repeat(36));
    let v = json_out(&run_with(None, &["inspect", "--json"], Some(&text)));
    assert_eq!(v["findings"], json!([{"kind": "GitHub Token", "line": 2}, {"kind": "Password Assignment", "line": 3}]));
}

#[test]
fn inspect_exits_zero_on_clean_text_from_stdin_or_a_file() {
    let o = run_with(None, &["inspect", "-"], Some("Hello, this is a plain note.\n"));
    assert_eq!((code(&o), out(&o).trim()), (0, "No secrets found."));
    let dir = tempfile::tempdir().unwrap();
    let f = dir.path().join("note.txt");
    std::fs::write(&f, "nothing to see").unwrap();
    let o = run_with(None, &["inspect", f.to_str().unwrap(), "--json"], None);
    assert_eq!(code(&o), 0);
    assert_eq!(json_out(&o), json!({"secrets_found": false, "findings": []}));
}

#[test]
fn inspect_agrees_with_the_app_on_every_shared_fixture() {
    let raw: Value = serde_json::from_str(include_str!("../../src/shared/secretFixtures.json")).unwrap();
    for (kind, want) in [("secret", 1), ("clean", 0)] {
        for s in raw[kind].as_array().unwrap() {
            let s = s.as_str().unwrap().replace("<>", "");
            let o = run_with(None, &["inspect"], Some(&s));
            assert_eq!(code(&o), want, "{kind} fixture gave {}: {s}", code(&o));
        }
    }
}

#[test]
fn inspect_refuses_a_missing_file_and_input_over_the_limit() {
    let o = run_with(None, &["inspect", "/nonexistent/promptpro-note.txt"], None);
    assert_eq!(code(&o), 2);
    assert!(errs(&o).contains("cannot read /nonexistent/promptpro-note.txt"));
    let o = run_with(None, &["inspect"], Some(&"a".repeat(1024 * 1024 + 1)));
    assert_eq!(code(&o), 2);
    assert!(errs(&o).contains("larger than"));
}

// ---------- the library ----------

#[test]
fn a_missing_library_is_an_error_and_is_not_created() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("none.db");
    let o = run_with(Some(&path), &["list"], None);
    assert_eq!(code(&o), 2);
    let e = errs(&o);
    assert_eq!(e.matches(path.to_str().unwrap()).count(), 1, "the path should be named once: {e}");
    assert!(e.contains("Open PromptPro once"), "{e}");
    assert!(!path.exists(), "the library was created");
}

#[test]
fn a_library_held_open_by_the_app_can_still_be_read() {
    let lib = Lib::new();
    // The app keeps its own connection open the whole time it runs.
    let app = Database::from_path(lib.path.clone()).unwrap();
    let v = json_out(&lib.run(&["list", "--json"], None));
    assert_eq!(v["count"], 6);
    drop(app);
}

#[test]
fn a_file_that_is_not_a_library_is_an_error() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("notes.db");
    std::fs::write(&path, "just some text, not SQLite").unwrap();
    let o = run_with(Some(&path), &["list"], None);
    assert_eq!(code(&o), 2);
    assert_eq!(std::fs::read_to_string(&path).unwrap(), "just some text, not SQLite");
}

// ---------- the command line ----------

#[test]
fn each_command_answers_help_without_opening_the_library() {
    for cmd in ["list", "show", "use", "inspect", "mcp"] {
        let o = run_with(Some(Path::new("/nonexistent/promptpro.db")), &[cmd, "--help"], None);
        assert_eq!(code(&o), 0, "{cmd}: {}", errs(&o));
        assert!(out(&o).starts_with(&format!("Usage: promptpro {cmd}")), "{cmd}: {}", out(&o));
    }
}

#[test]
fn help_version_and_unknown_commands() {
    let o = run_with(None, &["--help"], None);
    assert_eq!(code(&o), 0);
    assert!(out(&o).starts_with("Usage: promptpro <command>"));
    let o = run_with(None, &[], None);
    assert_eq!(code(&o), 2);
    assert!(errs(&o).starts_with("Usage:"));
    let o = run_with(None, &["--version"], None);
    assert_eq!(out(&o).trim(), format!("promptpro {}", env!("CARGO_PKG_VERSION")));
    let o = run_with(None, &["export"], None);
    assert_eq!(code(&o), 2);
    assert!(errs(&o).contains("unknown command export"));
}

// ---------- mcp ----------

fn mcp(lib: &Lib, messages: &[Value]) -> Vec<Value> {
    mcp_with(lib, &["mcp"], messages)
}

fn mcp_with(lib: &Lib, args: &[&str], messages: &[Value]) -> Vec<Value> {
    let input: String = messages.iter().map(|m| format!("{}\n", m)).collect();
    let o = lib.run(args, Some(&input));
    assert_eq!(code(&o), 0, "{}", errs(&o));
    out(&o).lines().map(|l| serde_json::from_str(l).unwrap()).collect()
}

fn call(id: u32, name: &str, args: Value) -> Value {
    json!({"jsonrpc": "2.0", "id": id, "method": "tools/call", "params": {"name": name, "arguments": args}})
}

#[test]
fn mcp_runs_a_whole_session_over_stdio() {
    let lib = Lib::new();
    let replies = mcp(&lib, &[
        json!({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "test", "version": "0"}}}),
        json!({"jsonrpc": "2.0", "method": "notifications/initialized"}),
        json!({"jsonrpc": "2.0", "id": 2, "method": "tools/list"}),
        call(3, "list_prompts", json!({"category": "Code"})),
        call(4, "show_prompt", json!({"prompt": "reply to"})),
        call(5, "use_prompt", json!({"prompt": "reply to", "values": {"name": "Ana", "topic": "tests", "tone": "friendly"}})),
        call(6, "use_prompt", json!({"prompt": "commit message", "clipboard": "docs: fix a typo"})),
        call(7, "use_prompt", json!({"prompt": "reply to"})),
        call(8, "inspect_text", json!({"text": "AKIAABCDEFGHIJKLMNOP"})),
        call(9, "no_such_tool", json!({})),
    ]);
    assert_eq!(replies.len(), 9, "the notification was answered: {replies:?}");
    assert_eq!(replies[0]["result"]["protocolVersion"], "2025-06-18");
    assert_eq!(replies[1]["result"]["tools"].as_array().unwrap().len(), 4);
    assert_eq!(replies[2]["result"]["structuredContent"]["count"], 3);
    assert_eq!(replies[3]["result"]["structuredContent"]["id"], "2b9a5c07-email");
    assert_eq!(replies[4]["result"]["structuredContent"]["text"], "Reply to Ana about tests in a friendly tone.");
    assert_eq!(replies[5]["result"]["structuredContent"]["text"], "Write a commit message for this change:\ndocs: fix a typo");
    assert_eq!(replies[6]["result"]["isError"], true);
    assert!(replies[6]["result"]["content"][0]["text"].as_str().unwrap().contains("missing a value for name, topic, tone"));
    assert_eq!(replies[7]["result"]["structuredContent"]["findings"][0]["kind"], "AWS Access Key");
    assert!(!replies[7].to_string().contains("AKIAABCDEFGHIJKLMNOP"));
    assert_eq!(replies[8]["error"]["code"], -32602, "an unknown tool is a protocol error: {}", replies[8]);
    assert!(replies[8]["error"]["message"].as_str().unwrap().contains("no_such_tool"));
    assert!(replies[8].get("result").is_none());
    for (i, r) in replies.iter().enumerate() {
        assert_eq!(r["id"], json!(i as u32 + 1), "reply {i} has the wrong id: {r}");
    }
}

fn get(id: u32, name: &str, args: Value) -> Value {
    json!({"jsonrpc": "2.0", "id": id, "method": "prompts/get", "params": {"name": name, "arguments": args}})
}

#[test]
fn mcp_lists_every_prompt_as_an_mcp_prompt_with_its_blanks_as_arguments() {
    let lib = Lib::new();
    let replies = mcp(&lib, &[
        json!({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "test", "version": "0"}}}),
        json!({"jsonrpc": "2.0", "id": 2, "method": "prompts/list"}),
    ]);
    assert_eq!(replies[0]["result"]["capabilities"]["prompts"], json!({}));
    let prompts = replies[1]["result"]["prompts"].as_array().unwrap();
    assert_eq!(prompts.len(), 6);
    let by_name = |n: &str| prompts.iter().find(|p| p["name"] == n).unwrap_or_else(|| panic!("no prompt named {n}: {prompts:?}")).clone();
    let reply = by_name("reply-to-name-about-topic-in-a-tone");
    assert_eq!(reply["arguments"], json!([
        {"name": "name", "description": "", "required": true},
        {"name": "topic", "description": "", "required": true},
        {"name": "tone", "description": "One of: friendly, formal", "required": true},
    ]));
    let review = by_name("review-this-pull-request");
    assert_eq!(review["arguments"][1], json!({"name": "words", "description": "Default: 200", "required": false}));
    let commit = by_name("write-a-commit-message-for-this-change");
    assert_eq!(commit["arguments"], json!([{"name": "clipboard", "description": "Text the prompt uses as the clipboard and selection", "required": true}]));
}

#[test]
fn mcp_get_prompt_fills_it_exactly_as_use_does() {
    let lib = Lib::new();
    let replies = mcp(&lib, &[
        get(1, "reply-to-name-about-topic-in-a-tone", json!({"name": "Sam", "topic": "the launch", "tone": "formal"})),
        get(2, "review-this-pull-request", json!({"focus": "security", "words": ""})),
        get(3, "write-a-commit-message-for-this-change", json!({"clipboard": "docs: fix a typo"})),
    ]);
    let used = out(&lib.run(&["use", "reply to", "--set", "name=Sam", "--set", "topic=the launch", "--set", "tone=formal"], None));
    assert_eq!(replies[0]["result"]["messages"], json!([{"role": "user", "content": {"type": "text", "text": used}}]));
    assert_eq!(replies[1]["result"]["messages"][0]["content"]["text"], "Review this pull request\nFocus on security.\nKeep it under 200 words.",
        "an empty argument keeps the default");
    assert_eq!(replies[2]["result"]["messages"][0]["content"]["text"], "Write a commit message for this change:\ndocs: fix a typo");
}

#[test]
fn mcp_get_prompt_refuses_a_missing_value_and_an_unknown_name() {
    let lib = Lib::new();
    let replies = mcp(&lib, &[
        get(1, "reply-to-name-about-topic-in-a-tone", json!({"name": "Sam", "tone": "formal"})),
        get(2, "write-a-commit-message-for-this-change", json!({})),
        get(3, "no-such-prompt", json!({})),
    ]);
    for r in &replies {
        assert_eq!(r["error"]["code"], -32602, "{r}");
        assert!(r.get("result").is_none(), "text returned with an error: {r}");
    }
    assert_eq!(replies[0]["error"]["message"], "missing a value for topic");
    assert!(replies[1]["error"]["message"].as_str().unwrap().contains("clipboard argument"));
    assert!(replies[2]["error"]["message"].as_str().unwrap().contains("prompts/list"));
}

#[test]
fn mcp_names_its_own_tool_when_no_prompt_matches() {
    let lib = Lib::new();
    let replies = mcp(&lib, &[call(1, "show_prompt", json!({"prompt": "zz"})), call(2, "use_prompt", json!({"prompt": "zz"}))]);
    for r in &replies {
        let text = r["result"]["content"][0]["text"].as_str().unwrap();
        assert_eq!(r["result"]["isError"], true);
        assert!(text.contains("no prompt matches 'zz'") && text.contains("list_prompts"), "{text}");
        assert!(!text.contains("promptpro list"), "terminal advice given to a tool caller: {text}");
    }
}

#[test]
fn a_short_id_start_names_the_four_character_minimum() {
    let lib = Lib::new();
    let o = lib.run(&["show", "8d4"], None);
    assert_eq!(code(&o), 2);
    assert!(errs(&o).contains("'8d4' is too short: an id start needs at least 4 characters"), "{}", errs(&o));
    assert_eq!(code(&lib.run(&["show", "8d43"], None)), 0);
}

#[test]
fn mcp_never_reads_the_system_clipboard() {
    let lib = Lib::new();
    let replies = mcp(&lib, &[call(1, "use_prompt", json!({"prompt": "commit message"}))]);
    assert_eq!(replies[0]["result"]["isError"], true);
    let text = replies[0]["result"]["content"][0]["text"].as_str().unwrap();
    assert!(text.contains("uses the clipboard") && text.contains("clipboard argument"), "{text}");
    assert!(!text.contains("pipe") && !text.contains("--clipboard"), "terminal advice given to a tool caller: {text}");
}

#[test]
fn mcp_answers_a_malformed_and_an_oversized_message_and_keeps_going() {
    let lib = Lib::new();
    let big = format!("{{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"ping\",\"pad\":\"{}\"}}", "x".repeat(1024 * 1024 + 10));
    let input = format!("{{oops\n{}\n{}\n", big, json!({"jsonrpc": "2.0", "id": 7, "method": "ping"}));
    let o = lib.run(&["mcp"], Some(&input));
    let replies: Vec<Value> = out(&o).lines().map(|l| serde_json::from_str(l).unwrap()).collect();
    assert_eq!(replies.len(), 3, "{replies:?}");
    assert_eq!(replies[0]["error"]["code"], -32700);
    assert_eq!(replies[1]["error"]["code"], -32600);
    assert_eq!(replies[2]["id"], 7);
    assert_eq!(replies[2]["result"], json!({}));
}

fn tool_names(reply: &Value) -> Vec<&str> {
    reply["result"]["tools"].as_array().unwrap().iter().map(|t| t["name"].as_str().unwrap()).collect()
}

const LIST_TOOLS: &str = r#"{"jsonrpc":"2.0","id":1,"method":"tools/list"}"#;

#[test]
fn mcp_offers_no_write_tool_unless_started_with_allow_write() {
    let lib = Lib::new();
    let before = lib.run(&["list", "--json"], None).stdout;
    let replies = mcp(&lib, &[
        serde_json::from_str(LIST_TOOLS).unwrap(),
        call(2, "add_prompt", json!({"text": "Sneaked in"})),
        call(3, "edit_prompt", json!({"prompt": "reply to", "text": "Changed"})),
    ]);
    assert_eq!(tool_names(&replies[0]), ["list_prompts", "show_prompt", "use_prompt", "inspect_text"]);
    assert_eq!((&replies[1]["error"]["code"], &replies[2]["error"]["code"]), (&json!(-32602), &json!(-32602)));
    assert_eq!(lib.run(&["list", "--json"], None).stdout, before, "the library changed");
    assert_eq!(code(&lib.run(&["mcp", "--write"], Some(""))), 2);
}

#[test]
fn mcp_with_allow_write_adds_and_edits_and_has_no_delete_tool() {
    let lib = Lib::to_write();
    let replies = mcp_with(&lib, &["mcp", "--allow-write"], &[
        serde_json::from_str(LIST_TOOLS).unwrap(),
        call(2, "add_prompt", json!({"text": "Plan the week", "category": "Work"})),
        call(3, "edit_prompt", json!({"prompt": "plan the week", "text": "Plan the month"})),
        call(4, "show_prompt", json!({"prompt": "plan the month"})),
        call(5, "delete_prompt", json!({"prompt": "plan the month"})),
        call(6, "edit_prompt", json!({"prompt": "plan the month"})),
        call(7, "add_prompt", json!({"text": "  "})),
        call(8, "add_prompt", json!({"text": 5})),
    ]);
    assert_eq!(tool_names(&replies[0]), ["list_prompts", "show_prompt", "use_prompt", "inspect_text", "add_prompt", "edit_prompt"]);
    let id = &replies[1]["result"]["structuredContent"]["id"];
    assert_eq!(&replies[2]["result"]["structuredContent"]["id"], id);
    assert_eq!(replies[3]["result"]["structuredContent"]["text"], "Plan the month");
    assert_eq!(replies[3]["result"]["structuredContent"]["category"], "Work");
    assert_eq!(replies[4]["error"]["code"], -32602);
    assert!(replies[5]["result"]["content"][0]["text"].as_str().unwrap().contains("text or category"), "{}", replies[5]);
    assert_eq!(replies[6]["result"]["isError"], true);
    assert_eq!(replies[7]["error"]["code"], -32602);
    let db = Database::from_path(lib.path.clone()).unwrap();
    let kept: Vec<String> = db.get_prompt_versions(id.as_str().unwrap()).unwrap().into_iter().map(|v| v.content).collect();
    assert_eq!(kept, ["Plan the week"]);
}

#[test]
fn a_text_the_agent_did_not_write_stays_in_history_however_often_it_edits() {
    let lib = Lib::to_write();
    let original = Database::from_path(lib.path.clone()).unwrap().get_prompts().unwrap().into_iter().find(|p| p.id == "2b9a5c07-email").unwrap().text;
    let edits: Vec<Value> = (0..60).map(|i| call(i, "edit_prompt", json!({"prompt": "2b9a5c07-email", "text": format!("Agent text {i}")}))).collect();
    let replies = mcp_with(&lib, &["mcp", "--allow-write"], &edits);
    assert!(replies.iter().all(|r| r["result"]["isError"] == false), "{replies:?}");
    let versions = Database::from_path(lib.path.clone()).unwrap().get_prompt_versions("2b9a5c07-email").unwrap();
    assert_eq!(versions.iter().filter(|v| v.content == original).count(), 1, "the user's text left the history");
    assert!(versions.len() <= 52, "{} versions", versions.len());
}

#[test]
fn an_empty_library_says_so_rather_than_no_match() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("promptpro.db");
    drop(Database::from_path(path.clone()).unwrap());
    let o = run_with(Some(&path), &["list"], None);
    assert_eq!((code(&o), out(&o).trim()), (0, "The library has no prompts yet."));
    let o = run_with(Some(&path), &["list", "--favorites"], None);
    assert_eq!(out(&o).trim(), "No prompts match.");
}

/// Writes the made-up library to $PROMPTPRO_DEMO_DIR/promptpro.db, for the manual's screenshots:
/// `PROMPTPRO_DEMO_DIR=/some/dir cargo test --test cli -- --ignored write_demo_library`
#[test]
#[ignore]
fn write_demo_library() {
    let dir = PathBuf::from(std::env::var("PROMPTPRO_DEMO_DIR").expect("set PROMPTPRO_DEMO_DIR"));
    std::fs::create_dir_all(&dir).unwrap();
    assert!(!dir.join("promptpro.db").exists(), "{} already holds a library", dir.display());
    make_library(&dir);
}

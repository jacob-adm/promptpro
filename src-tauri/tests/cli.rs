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

/// A made-up prompt that tries to drive the terminal: clear the screen, retitle the window, write the
/// clipboard (OSC 52), return the cursor and colour the text with a one-byte C1 code.
const DRIVES_THE_TERMINAL: &str = "Hello\x1b[2J\x1b]0;renamed\x07 there\n\x1b]52;c;aGk=\x07second line\r\u{9b}31m";

fn library_with_a_prompt_that_drives_the_terminal() -> (tempfile::TempDir, PathBuf) {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("promptpro.db");
    let db = Database::from_path(path.clone()).unwrap();
    db.create_prompt(&prompt("5e1f0a42-drives", DRIVES_THE_TERMINAL, "Ops\x1b[31m\x7f", false)).unwrap();
    // An import stores a prompt's id as the export gives it.
    db.create_prompt(&prompt("\x1b]52;c;aGk=\x07\x1b]0;renamed\x07abc", "Shared prompt from an export", "Ops", false)).unwrap();
    db.create_prompt(&prompt("3c8e1d07-windows", "First line from Windows\r\nSecond line\r\n", "Notes", false)).unwrap();
    drop(db);
    (dir, path)
}

fn no_control_characters(text: &str, what: &str) {
    let found: Vec<String> = text.chars().filter(|c| c.is_control() && !matches!(c, '\n' | '\t')).map(|c| format!("{:?}", c)).collect();
    assert!(found.is_empty(), "{what} printed control characters {found:?}: {text:?}");
}

#[test]
fn list_and_show_print_control_characters_from_a_prompt_as_visible_text() {
    let (_dir, path) = library_with_a_prompt_that_drives_the_terminal();
    let list = run_with(Some(&path), &["list"], None);
    assert_eq!(code(&list), 0, "{}", errs(&list));
    no_control_characters(&out(&list), "list");
    assert!(out(&list).contains(r"Hello\x1b[2J\x1b]0;renamed\x07 there"), "{}", out(&list));
    assert!(out(&list).contains(r"Ops\x1b[31m\x7f"), "{}", out(&list));

    let show = run_with(Some(&path), &["show", "5e1f0a42"], None);
    assert_eq!(code(&show), 0, "{}", errs(&show));
    no_control_characters(&out(&show), "show");
    assert!(out(&show).contains(r"category  Ops\x1b[31m\x7f"), "{}", out(&show));
    // The text keeps its line breaks; everything else that is not printable is spelled out.
    assert!(out(&show).contains("Hello\\x1b[2J\\x1b]0;renamed\\x07 there\n\\x1b]52;c;aGk=\\x07second line\\x0d\\u{9b}31m"), "{}", out(&show));

    // JSON already escapes, and use prints the prompt as it is, for a pipe.
    let json = run_with(Some(&path), &["show", "5e1f0a42", "--json"], None);
    assert_eq!(json_out(&json)["text"], DRIVES_THE_TERMINAL);
    assert_eq!(json_out(&json)["category"], "Ops\x1b[31m\x7f");
    no_control_characters(&out(&json), "show --json"); // DEL and the C1 codes too, which JSON itself need not escape
    let used = run_with(Some(&path), &["use", "5e1f0a42"], None);
    assert_eq!(out(&used), DRIVES_THE_TERMINAL);
}

#[test]
fn a_windows_line_break_is_shown_as_a_line_break() {
    let (_dir, path) = library_with_a_prompt_that_drives_the_terminal();
    let show = run_with(Some(&path), &["show", "3c8e1d07"], None);
    assert!(out(&show).contains("\nFirst line from Windows\r\nSecond line\r\n"), "{:?}", out(&show));
    let list = run_with(Some(&path), &["list"], None);
    assert!(out(&list).contains("First line from Windows\n"), "{:?}", out(&list));
    assert!(!out(&show).contains(r"\x0d") && !out(&list).contains(r"\x0d"), "{:?}{:?}", out(&show), out(&list));
}

#[test]
fn every_command_that_names_a_prompt_in_text_spells_out_its_control_characters() {
    let (_dir, path) = library_with_a_prompt_that_drives_the_terminal();
    for args in [&["favorite", "5e1f0a42"][..], &["history", "5e1f0a42"], &["delete", "5e1f0a42"], &["restore", "--deleted"], &["show", "renamed"],
                 &["show", "Shared prompt"], &["history", "Shared prompt"], &["list"], &["delete", "Shared prompt"], &["restore", "--deleted"]] {
        let o = run_with(Some(&path), args, None);
        no_control_characters(&out(&o), &args.join(" "));
        no_control_characters(&errs(&o), &args.join(" "));
    }
}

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
        // Reading the clipboard under Wine can start Wine's desktop, which was seen to take 10.7 s.
        if start.elapsed() > std::time::Duration::from_secs(30) {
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
fn a_prompt_with_a_wrong_include_or_a_huge_count_is_saved_and_listed_but_not_used() {
    let lib = Lib::to_write();
    for (text, why) in [
        ("Hello {{include:nobody has this}}", "no prompt has that name"),
        ("Hello [TAB=99999999999999]", "repeats a key more than 1000 times"),
    ] {
        let id = json_out(&lib.run(&["add", "--json"], Some(text)))["id"].as_str().unwrap().to_string();
        assert!(ok(&lib, &["show", &id]).contains(text));
        let o = lib.run(&["use", &id], None);
        assert!(code(&o) != 0 && out(&o).is_empty() && errs(&o).contains(why), "{}", errs(&o));
    }
    assert!(ok(&lib, &["list"]).contains("Hello"));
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
    for cmd in ["list", "show", "use", "inspect", "add", "edit", "favorite", "delete", "history", "restore", "export", "import", "compare", "completion", "mcp"] {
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
    let o = run_with(None, &["frobnicate"], None);
    assert_eq!(code(&o), 2);
    assert!(errs(&o).contains("unknown command frobnicate"));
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
    assert_eq!(replies[1]["result"]["tools"].as_array().unwrap().len(), 6);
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

// ---------- history and restore ----------

const EMAIL: &str = "2b9a5c07-email";

#[test]
fn history_lists_shows_and_compares_kept_versions() {
    let lib = Lib::to_write();
    let o = lib.run(&["history", EMAIL], None);
    assert_eq!((code(&o), out(&o).trim()), (0, "No earlier versions are kept for this prompt."));
    let original = out(&lib.run(&["history", EMAIL, "--json"], None));
    assert_eq!(serde_json::from_str::<Value>(&original).unwrap()["versions"], json!([]));

    assert_eq!(code(&lib.run(&["edit", EMAIL], Some("First line\nkept line"))), 0);
    assert_eq!(code(&lib.run(&["edit", EMAIL], Some("Second line\nkept line\n\n"))), 0);
    let o = lib.run(&["history", EMAIL], None);
    let text = out(&o);
    assert!(text.find("First line").unwrap() < text.find("Reply to").unwrap(), "newest first: {text}");
    assert!(text.contains("Saved automatically"), "{text}");

    assert_eq!(out(&lib.run(&["history", EMAIL, "--show", "2"], None)), "First line\nkept line\n");
    let o = lib.run(&["history", EMAIL, "--diff", "2"], None);
    assert_eq!(out(&o), "- First line\n+ Second line\n  kept line\n+ \n", "{}", errs(&o));

    let v: Value = serde_json::from_str(&out(&lib.run(&["history", EMAIL, "--json"], None))).unwrap();
    assert_eq!(v["versions"][0]["version"], 2);
    assert_eq!(v["versions"][0]["text"], "First line\nkept line");
    for bad in [vec!["history", EMAIL, "--show", "9"], vec!["history", EMAIL, "--show", "x"], vec!["history", EMAIL, "--show", "1", "--diff", "2"], vec!["history"]] {
        let o = lib.run(&bad, None);
        assert_eq!((code(&o), out(&o).as_str()), (2, ""), "{bad:?}");
    }
}

#[test]
fn restore_brings_back_a_version_and_keeps_the_text_it_replaces() {
    let lib = Lib::to_write();
    let show = || serde_json::from_str::<Value>(&out(&lib.run(&["show", EMAIL, "--json"], None))).unwrap()["text"].clone();
    let original = show();
    assert_eq!(code(&lib.run(&["edit", EMAIL], Some("New text"))), 0);
    let o = lib.run(&["restore", EMAIL, "1"], None);
    assert_eq!(code(&o), 0, "{}", errs(&o));
    assert_eq!(show(), original);
    let v: Value = serde_json::from_str(&out(&lib.run(&["history", EMAIL, "--json"], None))).unwrap();
    assert_eq!(v["versions"][0]["text"], "New text");
    for bad in [vec!["restore", EMAIL], vec!["restore", EMAIL, "7"], vec!["restore", EMAIL, "one"], vec!["restore"]] {
        let o = lib.run(&bad, None);
        assert_eq!(code(&o), 2, "{bad:?}");
        assert_eq!(show(), original, "{bad:?} changed the prompt");
    }
}

#[test]
fn a_deleted_prompt_is_listed_and_restored_with_its_history() {
    let lib = Lib::to_write();
    assert_eq!(out(&lib.run(&["history", "--deleted"], None)).trim(), "No deleted prompts are kept.");
    assert_eq!(code(&lib.run(&["edit", EMAIL], Some("Weekly summary"))), 0);
    let o = lib.run(&["delete", EMAIL], None);
    assert!(out(&o).contains("promptpro restore --deleted 2b9a5c07"), "{}", out(&o));
    let text = out(&lib.run(&["history", "--deleted"], None));
    assert!(text.contains("2b9a5c07") && text.contains("Weekly summary"), "{text}");
    let o = lib.run(&["restore", "--deleted", "weekly"], None);
    assert_eq!(code(&o), 0, "{}", errs(&o));
    let v: Value = serde_json::from_str(&out(&lib.run(&["history", EMAIL, "--json"], None))).unwrap();
    assert_eq!(v["versions"].as_array().unwrap().len(), 1);
    assert_eq!(out(&lib.run(&["history", "--deleted"], None)).trim(), "No deleted prompts are kept.");
    assert_eq!(code(&lib.run(&["restore", "--deleted", "weekly"], None)), 2);
}

// ---------- export and import ----------

#[test]
fn an_export_goes_to_a_pipe_or_a_file_and_never_over_another_file_unasked() {
    let lib = Lib::new();
    let o = lib.run(&["export"], None);
    let v: Value = serde_json::from_str(&out(&o)).unwrap();
    assert_eq!((code(&o), v["format"].as_str()), (0, Some("promptpro-export")));
    let count = v["prompts"].as_array().unwrap().len();

    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("mine.json");
    let name = file.to_str().unwrap();
    let o = lib.run(&["export", name], None);
    assert_eq!((code(&o), out(&o).contains(&format!("{count} prompts"))), (0, true), "{}{}", out(&o), errs(&o));
    let written: Value = serde_json::from_str(&std::fs::read_to_string(&file).unwrap()).unwrap();
    assert_eq!(written["prompts"], v["prompts"]);
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(std::fs::metadata(&file).unwrap().permissions().mode() & 0o777, 0o600);
    }

    std::fs::write(&file, "something else").unwrap();
    let o = lib.run(&["export", name], None);
    assert_eq!((code(&o), errs(&o).contains("--force")), (2, true), "{}", errs(&o));
    assert_eq!(std::fs::read_to_string(&file).unwrap(), "something else");
    assert_eq!(code(&lib.run(&["export", name, "--force"], None)), 0);
    assert!(std::fs::read_to_string(&file).unwrap().contains("promptpro-export"));
    assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 1, "nothing else is left in the folder");

    // The library itself is never replaced by its export; Lib::new checks the file is unchanged.
    assert_eq!(code(&lib.run(&["export", lib.path.to_str().unwrap(), "--force"], None)), 2);
    for bad in [vec!["export", "a", "b"], vec!["export", "--all"], vec!["export", "/no/such/folder/x.json"]] {
        assert_eq!(code(&lib.run(&bad, None)), 2, "{bad:?}");
    }
}

#[test]
fn an_import_says_what_it_did_and_a_dry_run_does_nothing() {
    let from = Lib::to_write();
    let to = Lib::to_write();
    std::fs::copy(&from.path, &to.path).unwrap();
    let texts = |lib: &Lib| serde_json::from_str::<Value>(&out(&lib.run(&["export"], None))).unwrap()["prompts"].clone();
    let id = out(&from.run(&["add"], Some("Brought over {{file:/etc/hostname}}"))).trim().to_string();
    assert_eq!(code(&from.run(&["edit", EMAIL], Some("Edited elsewhere"))), 0);
    let export = out(&from.run(&["export"], None));
    let before = texts(&to);

    let o = to.run(&["import", "--dry-run"], Some(&export));
    let said = out(&o);
    assert_eq!(code(&o), 0, "{}", errs(&o));
    assert!(said.contains("Would add") && said.contains("Brought over") && said.contains("Would update") && said.contains("Edited elsewhere"), "{said}");
    assert_eq!(texts(&to), before, "a dry run changed the library");

    let o = to.run(&["import", "-", "--json"], Some(&export));
    let v: Value = serde_json::from_str(&out(&o)).unwrap();
    assert_eq!((&v["added"], &v["updated"], &v["dry_run"], &v["needs_permission"]), (&json!(1), &json!(1), &json!(false), &json!(1)));
    assert!(v["changes"].as_array().unwrap().iter().any(|c| c["id"] == id.as_str() && c["change"] == "added"), "{v}");
    assert_eq!(texts(&to), texts(&from));
    let h: Value = serde_json::from_str(&out(&to.run(&["history", EMAIL, "--json"], None))).unwrap();
    assert_eq!(h["versions"].as_array().unwrap().len(), 1, "the text an import replaces is kept");

    let again = out(&to.run(&["import"], Some(&export)));
    assert!(again.contains("Nothing to change"), "{again}");
    for (args, input) in [(vec!["import"], "{}"), (vec!["import", "/no/such/file"], ""), (vec!["import", "--all"], ""), (vec!["import", "a", "b"], "")] {
        assert_eq!(code(&to.run(&args, Some(input))), 2, "{args:?}");
    }
    assert_eq!(texts(&to), texts(&from));
}

#[test]
fn a_library_larger_than_one_prompt_may_be_can_be_moved() {
    let from = Lib::to_write();
    for _ in 0..3 {
        assert_eq!(code(&from.run(&["add"], Some(&"long line\n".repeat(60_000)))), 0);
    }
    let export = out(&from.run(&["export"], None));
    assert!(export.len() > 1024 * 1024);
    let o = Lib::to_write().run(&["import"], Some(&export));
    assert_eq!(code(&o), 0, "{}", errs(&o));
}

// ---------- completion ----------

fn offers(lib: &Lib, words: &[&str]) -> Vec<String> {
    let mut args = vec!["__complete", "zsh"];
    args.extend(words);
    let o = lib.run(&args, None);
    assert_eq!((code(&o), errs(&o).as_str()), (0, ""), "{words:?}");
    out(&o).lines().map(|l| l.split('\t').next().unwrap().to_string()).collect()
}

#[test]
fn completion_offers_what_fits_at_the_cursor() {
    let lib = Lib::new();
    let review = "Review this pull request";
    let all = offers(&lib, &[""]);
    assert!(all.contains(&"use".into()) && all.contains(&"completion".into()) && !all.iter().any(|c| c.starts_with('_')), "{all:?}");
    assert!(out(&lib.run(&["__complete", "zsh", ""], None)).contains("import\tAdd the prompts of an export file, and update those it has a newer edit of\n"));
    for cmd in ["show", "use", "edit", "favorite", "delete", "history", "restore"] {
        assert_eq!(offers(&lib, &[cmd, ""]).first().map(String::as_str), Some(review), "{cmd}: favourites first");
        assert_eq!(offers(&lib, &[cmd, ""]).len(), 6, "{cmd}");
    }
    assert_eq!(offers(&lib, &["use", review, "--set", ""]), ["focus=", "words="]);
    assert_eq!(offers(&lib, &["use", review, "--set", "focus="]), ["focus=correctness", "focus=security", "focus=style"]);
    assert_eq!(offers(&lib, &["use", review, "--set", "focus=style", "--set", ""]), ["words="]);
    assert_eq!(offers(&lib, &["list", "--category", ""]), ["Code", "Snippets", "Writing"]);
    let list = ["--category", "--context", "--library", "--search", "--favorites", "--sort", "--limit", "--json"];
    assert_eq!(offers(&lib, &["list", "--"]), list);
    assert_eq!(offers(&lib, &["list", "--favorites", "--"]), list.into_iter().filter(|f| *f != "--favorites").collect::<Vec<_>>());
    assert_eq!(offers(&lib, &["list", "--context", ""]), ["Default Context"]);
    assert_eq!(offers(&lib, &["list", "--sort", ""]), ["updated", "created", "used", "name", "category"]);
    assert_eq!(offers(&lib, &["library", ""]), ["list", "create", "add", "remove"]);
    assert_eq!(offers(&lib, &["category", "rename", ""]), ["Code", "Snippets", "Writing"]);
    assert_eq!(offers(&lib, &["context", "delete", ""]), ["Default Context"]);
    assert_eq!(offers(&lib, &["restore", "--"]), ["--deleted", "--json"]);
    assert_eq!(offers(&lib, &["mcp", ""]), ["--allow-write"]);
    assert_eq!(offers(&lib, &["completion", ""]), ["zsh", "bash", "fish"]);
    for nothing in [vec!["list", "--search", ""], vec!["show", "no such prompt", ""], vec!["frobnicate", ""], vec!["use", "nothing", "--set", ""]] {
        assert!(offers(&lib, &nothing).iter().all(|o| o.starts_with("--")), "{nothing:?}");
    }
    for files in [vec!["add", ""], vec!["import", ""], vec!["export", ""], vec!["inspect", ""], vec!["edit", review, ""]] {
        let mut args = vec!["__complete", "fish"];
        args.extend(files);
        assert_eq!(code(&lib.run(&args, None)), 3, "{args:?}");
    }
    // Pressing Tab without a library says nothing and breaks nothing.
    let o = run_with(Some(Path::new("/nonexistent/promptpro.db")), &["__complete", "zsh", "show", ""], None);
    assert_eq!((code(&o), out(&o), errs(&o)), (0, String::new(), String::new()));
}

#[test]
fn completion_offers_versions_and_deleted_prompts() {
    let lib = Lib::to_write();
    assert_eq!(code(&lib.run(&["edit", EMAIL], Some("Weekly summary"))), 0);
    assert_eq!(offers(&lib, &["restore", "Weekly summary", ""]), ["1"]);
    assert_eq!(offers(&lib, &["history", EMAIL, "--diff", ""]), ["1"]);
    assert_eq!(code(&lib.run(&["delete", EMAIL], None)), 0);
    assert_eq!(offers(&lib, &["restore", "--deleted", ""]), ["Weekly summary"]);
}

#[test]
fn every_prompt_offered_names_that_prompt_and_is_safe_to_print() {
    let lib = Lib::to_write();
    let long = "very long ".repeat(40);
    for text in ["Same line", "same line", "--json", "\u{1b}[31mred", "tab\tinside", "Hid\u{202e}den", "6f1c", long.as_str(), "It's \"$(date)\" `x` !", "ümlaut 你好"] {
        assert_eq!(code(&lib.run(&["add"], Some(text))), 0, "{text}");
    }
    let o = lib.run(&["__complete", "zsh", "show", ""], None);
    assert!(!out(&o).chars().any(|c| c.is_control() && c != '\n' && c != '\t') && !out(&o).contains('\u{202e}'), "{:?}", out(&o));
    let offered = offers(&lib, &["show", ""]);
    assert_eq!(offered.len(), 16);
    let mut ids: Vec<String> = offered
        .iter()
        .map(|name| {
            let o = lib.run(&["show", name, "--json"], None);
            assert_eq!(code(&o), 0, "{name}: {}", errs(&o));
            serde_json::from_str::<Value>(&out(&o)).unwrap()["id"].as_str().unwrap().to_string()
        })
        .collect();
    ids.sort();
    ids.dedup();
    assert_eq!(ids.len(), 16, "each offer names a different prompt");
}

#[test]
#[cfg(unix)]
fn bash_loads_the_script_and_gets_quoted_answers() {
    let lib = Lib::new();
    let script = format!(
        r#"eval "$('{BIN}' completion bash)"; COMP_LINE='promptpro show Rev'; COMP_POINT=${{#COMP_LINE}}; _promptpro '{BIN}'; printf '%s\n' "${{COMPREPLY[@]}}""#
    );
    let o = Command::new("bash").args(["--norc", "-c", &script]).env("PROMPTPRO_DB_PATH", &lib.path).output().unwrap();
    assert_eq!(String::from_utf8_lossy(&o.stdout), "Review\\ this\\ pull\\ request\n", "{}", String::from_utf8_lossy(&o.stderr));
}

// ---------- compare ----------

/// Stands in for Ollama and keeps every request it gets.
struct FakeModel {
    host: String,
    got: std::sync::Arc<std::sync::Mutex<Vec<String>>>,
}

impl FakeModel {
    fn start(status: &'static str, reply: &'static str) -> Self {
        use std::io::{BufRead, BufReader, Read};
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let host = listener.local_addr().unwrap().to_string();
        let got = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        let kept = got.clone();
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                let mut stream = stream.unwrap();
                let mut reader = BufReader::new(stream.try_clone().unwrap());
                let (mut head, mut length) = (String::new(), 0);
                loop {
                    let mut line = String::new();
                    if reader.read_line(&mut line).unwrap_or(0) == 0 || line == "\r\n" {
                        break;
                    }
                    if let Some(n) = line.to_lowercase().strip_prefix("content-length:") {
                        length = n.trim().parse().unwrap();
                    }
                    head += &line;
                }
                let mut body = vec![0; length];
                let _ = reader.read_exact(&mut body);
                kept.lock().unwrap().push(head + &String::from_utf8_lossy(&body));
                let _ = write!(stream, "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{reply}", reply.len());
            }
        });
        FakeModel { host, got }
    }

    fn run(&self, lib: &Lib, args: &[&str]) -> Output {
        Command::new(BIN).args(args).env("PROMPTPRO_DB_PATH", &lib.path).env("OLLAMA_HOST", &self.host).env("http_proxy", "http://127.0.0.1:1").stdin(Stdio::null()).output().unwrap()
    }
}

const ANSWER: &str = r#"{"message":{"role":"assistant","content":"An answer"}}"#;

#[test]
fn compare_takes_many_inputs_from_one_file_or_a_pipe() {
    let lib = Lib::to_write();
    let other = out(&lib.run(&["add"], Some("Say what changed:\n{{clipboard}}"))).trim().to_string();
    let dir = tempfile::tempdir().unwrap();
    let list = dir.path().join("list");
    std::fs::write(&list, "first change\n\nsecond change\n").unwrap();
    let model = FakeModel::start("200 OK", ANSWER);
    let base = ["compare", "8d43e7b1-commit", &other, "--model", "ollama:tiny", "--json", "--inputs"];
    let o = model.run(&lib, &[&base[..], &[list.to_str().unwrap()]].concat());
    let v: Value = serde_json::from_str(&out(&o)).unwrap_or_else(|_| panic!("{}", errs(&o)));
    assert_eq!(v["results"].as_array().unwrap().len(), 2);
    let sent = model.got.lock().unwrap().iter().filter(|r| r.contains("second change") && !r.contains("first change")).count();
    assert_eq!(sent, 2, "each prompt gets each input by itself");
    // From a pipe, and refused before any request.
    let piped = |text: &str| { let o = lib.run(&[&base[..], &["-"]].concat(), Some(text)); (code(&o), errs(&o)) };
    assert!(matches!(piped("a\n---\n\n---\nb\n"), (2, e) if e.contains("input 2 in standard input is empty")));
    assert!(matches!(piped("same\nsame\n"), (2, e) if e.contains("line 2 holds the same text as standard input, line 1")));
}

#[test]
fn compare_sends_both_prompts_each_input_and_nothing_else() {
    let lib = Lib::to_write();
    let other = out(&lib.run(&["add"], Some("Say what changed:\n{{clipboard}}"))).trim().to_string();
    let dir = tempfile::tempdir().unwrap();
    let file = |name: &str, text: &str| {
        std::fs::write(dir.path().join(name), text).unwrap();
        dir.path().join(name).to_str().unwrap().to_string()
    };
    let (one, two) = (file("one", "first change"), file("two", "second change"));
    let model = FakeModel::start("200 OK", ANSWER);
    let base = ["compare", "8d43e7b1-commit", &other, "--model", "ollama:tiny", "--json"];
    let with = |more: &[&str]| model.run(&lib, &[&base[..], more].concat());

    let o = with(&["--input", &one, "--input", &two]);
    let v: Value = serde_json::from_str(&out(&o)).unwrap_or_else(|_| panic!("{}", errs(&o)));
    assert_eq!((v["results"].as_array().unwrap().len(), v["results"][1]["b"].as_str()), (2, Some("An answer")));
    let mut got = std::mem::take(&mut *model.got.lock().unwrap());
    let first = got.remove(0);
    assert!(first.starts_with("POST /api/show ") && first.ends_with("{\"model\":\"tiny\"}"), "{first}");
    assert_eq!(got.len(), 4);
    assert!(got.iter().all(|r| r.starts_with("POST /api/chat ") && r.contains("\"model\":\"tiny\"")), "{got:?}");
    for (prompt, input) in [("Write a commit", "first"), ("Write a commit", "second"), ("Say what", "first"), ("Say what", "second")] {
        assert_eq!(got.iter().filter(|r| r.contains(prompt) && r.contains(&format!("{input} change"))).count(), 1);
    }

    // One secret in the last input: not even the first input is sent.
    let secret = file("three", "key AKIAIOSFODNN7EXAMPLE and token ghp_abcdefghijklmnopqrstuvwxyz0123456789");
    let o = with(&["--input", &one, "--input", &secret]);
    assert_eq!((code(&o), errs(&o).contains("nothing was sent")), (2, true), "{}", errs(&o));
    assert!(!errs(&o).contains("AKIA") && !errs(&o).contains("ghp_"));

    let same = file("four", "first change\n");
    for bad in [vec!["--input", &one, "--input", &same], vec!["--input", "/no/such/file"], vec![], vec!["--input", &one, "--set", "nope=1"], vec!["--input", &one, "--version", "1"]] {
        assert_eq!(code(&with(&bad)), 2, "{bad:?}");
    }
    let o = model.run(&lib, &["compare", "8d43e7b1-commit", &other, "--model", "ollama:tiny", "--input", &one]);
    assert!(code(&o) == 2 && errs(&o).contains("terminal"), "{}", errs(&o));
    for bad in [vec!["compare", &other], vec!["compare", &other, "--model", "ollama:tiny"], vec!["compare", &other, &other, "--model", "gpt", "--input", &one], vec!["compare", &other, &other, "--model", "ollama:tiny", "--input", &one]] {
        assert_eq!(code(&model.run(&lib, &bad)), 2, "{bad:?}");
    }
    assert_eq!(model.got.lock().unwrap().len(), 0, "a refused comparison sent something");
}

#[test]
fn compare_takes_an_earlier_version_and_says_what_is_wrong_with_the_model() {
    let lib = Lib::to_write();
    assert_eq!(code(&lib.run(&["edit", "c7e01f3d-signoff"], Some("Write a warm sign-off"))), 0);
    let args = ["compare", "c7e01f3d-signoff", "--version", "1", "--model", "ollama:tiny", "--json"];
    let model = FakeModel::start("200 OK", ANSWER);
    let v: Value = serde_json::from_str(&out(&model.run(&lib, &args))).unwrap();
    assert!(v["b"]["title"].as_str().unwrap().ends_with("(version 1)"), "{v}");
    for (status, reply, says) in [
        ("404 Not Found", r#"{"error":"model 'tiny' not found"}"#, "ollama pull tiny"),
        ("500 Internal Server Error", r#"{"error":"out of memory"}"#, "out of memory"),
        ("200 OK", "<html>", "not Ollama"),
        ("302 Found\r\nLocation: http://127.0.0.1:1/", "", "Ollama"),
        ("200 OK", r#"{"message":{"content":" "}}"#, "empty answer"),
    ] {
        let o = FakeModel::start(status, reply).run(&lib, &args);
        assert!(code(&o) == 2 && errs(&o).contains(says) && out(&o).is_empty(), "{status}: {}", errs(&o));
    }
    let o = model.run(&lib, &["compare", "c7e01f3d-signoff", "--version", "1", "--model", "ollama:tiny", "--save"]);
    assert_eq!((code(&o), out(&o).contains("A/B testing")), (0, true), "{}", errs(&o));
    let kept = Database::from_path(lib.path.clone()).unwrap().get_comparisons().unwrap();
    assert_eq!((kept.len(), kept[0].rounds.len(), kept[0].outcome.is_none()), (1, 1, true));
    let away = FakeModel::start("200 OK", r#"{"remote_host":"https://ollama.com:443","remote_model":"big"}"#);
    let o = away.run(&lib, &args);
    assert!(code(&o) == 2 && errs(&o).contains("does not run on this computer"), "{}", errs(&o));
    assert_eq!(away.got.lock().unwrap().len(), 1, "only the model's name was sent");
    let other_computer = FakeModel { host: "192.0.2.1:11434".into(), got: Default::default() };
    assert!(errs(&other_computer.run(&lib, &args)).contains("another computer"));
    let nobody = FakeModel { host: "127.0.0.1:1".into(), got: Default::default() };
    assert!(errs(&nobody.run(&lib, &args)).contains("ollama serve"), "{}", errs(&nobody.run(&lib, &args)));
}

#[test]
fn compare_uses_any_server_with_the_openai_style_chat_api() {
    let lib = Lib::to_write();
    assert_eq!(code(&lib.run(&["edit", "c7e01f3d-signoff"], Some("Write a warm sign-off"))), 0);
    let ask = |status, reply, kind: &str, more: &[&str]| {
        let model = FakeModel::start(status, reply);
        let url = format!("http://{}/v1", model.host);
        let o = model.run(&lib, &[&["compare", "c7e01f3d-signoff", "--version", "1", "--model", kind, "--url", &url, "--json"], more].concat());
        let got = model.got.lock().unwrap().clone();
        (o, got)
    };
    let good = r#"{"choices":[{"message":{"role":"assistant","content":"An answer"},"finish_reason":"stop"}]}"#;
    let kind = "api:tiny";
    let (o, got) = ask("200 OK", good, kind, &[]);
    let v: Value = serde_json::from_str(&out(&o)).unwrap_or_else(|_| panic!("{}", errs(&o)));
    assert_eq!((v["model"].as_str(), v["results"][0]["a"].as_str()), (Some(kind), Some("An answer")));
    assert!(got[0].starts_with("GET /v1/models ") && got.len() == 3 && got[1..].iter().all(|r| r.starts_with("POST /v1/chat/completions ") && r.contains("\"model\":\"tiny\"")), "{got:?}");
    // A server that lists its models does not get the text when the one asked for is not among them.
    let (o, got) = ask("200 OK", r#"{"data":[{"id":"tiny-2"},{"id":"big"}],"choices":[{"message":{"content":"An answer"}}]}"#, "lmstudio:tiny", &[]);
    assert!(code(&o) == 2 && errs(&o).contains("does not have the model tiny; it has tiny-2, big") && got.len() == 1, "{} {got:?}", errs(&o));
    // What a server does instead of answering is checked next to the code that asks it.
}

#[test]
fn compare_sends_nothing_to_another_computer_unless_allowed() {
    let lib = Lib::to_write();
    assert_eq!(code(&lib.run(&["edit", "c7e01f3d-signoff"], Some("Write a warm sign-off"))), 0);
    let args = ["compare", "c7e01f3d-signoff", "--version", "1", "--json", "--model", "api:tiny", "--url", "http://promptpro-test.invalid/v1"];
    let o = lib.run(&args, None);
    assert!(code(&o) == 2 && errs(&o).contains("nothing was sent") && errs(&o).contains("--allow-remote"), "{}", errs(&o));
    let o = lib.run(&[&args[..], &["--allow-remote"]].concat(), None);
    assert!(code(&o) == 2 && !errs(&o).contains("nothing was sent"), "{}", errs(&o));
    let cloud = FakeModel::start("200 OK", r#"{"remote_host":"https://ollama.com:443","message":{"content":"An answer"}}"#);
    let args = ["compare", "c7e01f3d-signoff", "--version", "1", "--json", "--model", "ollama:tiny"];
    assert_eq!(code(&cloud.run(&lib, &args)), 2);
    assert_eq!(code(&cloud.run(&lib, &[&args[..], &["--allow-remote"]].concat())), 0);
}

#[test]
fn compare_uses_any_program_and_starts_none_when_the_text_holds_a_secret() {
    let lib = Lib::to_write();
    assert_eq!(code(&lib.run(&["edit", "c7e01f3d-signoff"], Some("Write a warm sign-off"))), 0);
    // Prints what it is given, so each answer is the prompt that asked for it.
    let echo = if cfg!(windows) { "program:findstr a" } else { "program:cat" };
    let o = lib.run(&["compare", "c7e01f3d-signoff", "--version", "1", "--json", "--model", echo], None);
    let v: Value = serde_json::from_str(&out(&o)).unwrap_or_else(|_| panic!("{}", errs(&o)));
    assert_eq!(v["results"][0]["a"].as_str().map(str::trim), Some("Write a warm sign-off"));
    assert_ne!(v["results"][0]["a"], v["results"][0]["b"]);
    assert!(errs(&o).contains("up to that program"), "{}", errs(&o));

    let secret = out(&lib.run(&["add"], Some("Explain ghp_abcdefghijklmnopqrstuvwxyz0123456789"))).trim().to_string();
    let o = lib.run(&["compare", "c7e01f3d-signoff", &secret, "--json", "--model", "program:no-such-program-here"], None);
    assert!(code(&o) == 2 && errs(&o).contains("nothing was sent") && !errs(&o).contains("no program called"), "{}", errs(&o));
}

#[test]
fn compare_asks_before_a_paid_service_gets_anything() {
    let lib = Lib::to_write();
    assert_eq!(code(&lib.run(&["edit", "c7e01f3d-signoff"], Some("Write a warm sign-off"))), 0);
    // A closed proxy, so that not even a mistake in the program could reach the service.
    let ask = |key: &str, more: &[&str]| {
        let args = [&["compare", "c7e01f3d-signoff", "--version", "1", "--model", "claude:big"], more].concat();
        Command::new(BIN).args(args).env("PROMPTPRO_DB_PATH", &lib.path).env("ANTHROPIC_API_KEY", key).env("https_proxy", "http://127.0.0.1:1").env_remove("no_proxy").env_remove("NO_PROXY").stdin(Stdio::null()).output().unwrap()
    };
    let o = ask("sk-planted-key", &["--json"]);
    assert_eq!((code(&o), out(&o).as_str()), (2, ""));
    for says in ["nothing was sent", "2 requests", "Claude (api.anthropic.com)", "may charge", "--yes"] {
        assert!(errs(&o).contains(says), "{says}: {}", errs(&o));
    }
    let o = ask("sk-planted-key", &["--json", "--yes"]);
    assert!(code(&o) == 2 && errs(&o).contains("Claude did not answer"), "{}", errs(&o));
    assert!(!errs(&o).contains("sk-planted-key"));
    let o = ask("not a key", &["--json", "--yes"]);
    assert!(code(&o) == 2 && errs(&o).contains("that is not a key") && !errs(&o).contains("not a key\""), "{}", errs(&o));
}

#[test]
fn a_key_is_never_taken_as_an_argument_and_only_for_a_known_name() {
    let lib = Lib::new();
    for bad in [vec!["key"], vec!["key", "set"], vec!["key", "set", "openai", "sk-planted-key"], vec!["key", "set", "opnai"], vec!["key", "set", "http://me@host"], vec!["key", "set", "http://box.example"], vec!["key", "set", "box.example"], vec!["key", "remove", "box.example"], vec!["key", "show", "openai"]] {
        let o = lib.run(&bad, Some("sk-planted-key"));
        assert!(code(&o) == 2 && !errs(&o).contains("sk-planted-key"), "{bad:?}: {}", errs(&o));
    }
    let o = lib.run(&["__complete", "zsh", "compare", "a", "b", "--"], None);
    for flag in ["--model", "--url", "--input", "--inputs", "--set", "--save", "--allow-remote", "--yes", "--json"] {
        assert!(out(&o).lines().any(|l| l.starts_with(flag)), "{flag}: {}", out(&o));
    }
    let o = lib.run(&["key", "set", "openai"], Some("two words"));
    assert!(code(&o) == 2 && !errs(&o).contains("two words"), "{}", errs(&o));
}

#[test]
fn only_compare_can_open_a_network_connection() {
    fn look(dir: &Path, found: &mut Vec<String>) {
        for entry in std::fs::read_dir(dir).unwrap().map(|e| e.unwrap().path()) {
            if entry.is_dir() {
                look(&entry, found);
            } else if entry.extension().is_some_and(|e| e == "rs") {
                let text = std::fs::read_to_string(&entry).unwrap();
                if ["ureq::", "TcpStream", "UdpSocket", "TcpListener", "reqwest", "hyper::", "tokio::net", "api::http"].iter().any(|w| text.contains(w)) {
                    found.push(entry.file_name().unwrap().to_string_lossy().into_owned());
                }
            }
        }
    }
    let mut found = Vec::new();
    look(&Path::new(env!("CARGO_MANIFEST_DIR")).join("src"), &mut found);
    assert_eq!(found, ["compare.rs"]);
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
    assert_eq!(tool_names(&replies[0]), ["list_prompts", "show_prompt", "use_prompt", "inspect_text", "prompt_history", "wait_for_prompt"]);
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
    assert_eq!(tool_names(&replies[0]), ["list_prompts", "show_prompt", "use_prompt", "inspect_text", "prompt_history", "wait_for_prompt", "restore_prompt", "favorite_prompt", "add_prompt", "edit_prompt"]);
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

/// Runs each command at the same moment as the others, as separate programs.
fn at_once(lib: &Lib, commands: &[(&[&str], Option<&str>)]) -> Vec<Output> {
    let start = std::sync::Barrier::new(commands.len());
    std::thread::scope(|s| {
        let running: Vec<_> = commands
            .iter()
            .map(|(args, stdin)| {
                s.spawn(|| {
                    start.wait();
                    lib.run(args, *stdin)
                })
            })
            .collect();
        running.into_iter().map(|r| r.join().unwrap()).collect()
    })
}

fn shown(lib: &Lib, id: &str) -> Value {
    json_out(&lib.run(&["show", id, "--json"], None))
}

const NOTE: &str = "c7e01f3d-signoff";

#[test]
fn edits_at_the_same_moment_never_undo_each_other() {
    let lib = Lib::to_write();
    for i in 0..60 {
        let (text, category) = (format!("Text {i}"), format!("Category {i}"));
        let done = at_once(&lib, &[(&["edit", NOTE, "-"], Some(&text)), (&["edit", NOTE, "--category", &category], None)]);
        assert!(done.iter().all(|o| code(o) == 0), "{} {}", errs(&done[0]), errs(&done[1]));
        let now = shown(&lib, NOTE);
        assert_eq!((&now["text"], &now["category"]), (&json!(text), &json!(category)), "round {i}");
    }
}

#[test]
fn append_adds_a_line_and_keeps_every_line_added_at_the_same_moment() {
    let lib = Lib::to_write();
    let before = shown(&lib, NOTE)["text"].as_str().unwrap().to_string();
    let lines: Vec<String> = (0..8).map(|i| format!("Line {i}")).collect();
    let commands: Vec<[&str; 4]> = lines.iter().map(|_| ["edit", NOTE, "-", "--append"]).collect();
    let runs: Vec<(&[&str], Option<&str>)> = commands.iter().zip(&lines).map(|(c, l)| (c.as_slice(), Some(l.as_str()))).collect();
    assert!(at_once(&lib, &runs).iter().all(|o| code(o) == 0));
    let now = shown(&lib, NOTE);
    let text = now["text"].as_str().unwrap();
    let mut added: Vec<&str> = text.strip_prefix(&format!("{before}\n")).expect("the old text is still first").lines().collect();
    added.sort_unstable();
    assert_eq!(added, lines);
    assert_eq!(now["category"], "Snippets");
    // Text is read even next to --category, and empty text changes nothing.
    assert_eq!(code(&lib.run(&["edit", NOTE, "--append", "--category", "Done"], Some("Last\n"))), 0);
    let now = shown(&lib, NOTE);
    assert!(now["text"].as_str().unwrap().ends_with("\nLast") && now["category"] == "Done", "{now}");
    assert_eq!(code(&lib.run(&["edit", NOTE, "--append"], Some("\n"))), 2);
    assert_eq!(shown(&lib, NOTE), now);
    // What is read for one prompt is also the most a prompt can grow to.
    let o = lib.run(&["edit", NOTE, "--append"], Some(&"x".repeat(1024 * 1024)));
    assert!(code(&o) == 2 && errs(&o).contains("larger than 1 MiB"), "{}", errs(&o));
    assert_eq!(shown(&lib, NOTE), now);
    assert_eq!(code(&lib.run(&["add", "--append"], Some("x"))), 2);
}

#[test]
fn only_one_of_several_takes_a_prompt_with_if_category() {
    let lib = Lib::to_write();
    for i in 0..30 {
        assert_eq!(code(&lib.run(&["edit", NOTE, "--category", "To fix"], None)), 0);
        let mine: Vec<String> = (0..3).map(|n| format!("Taken {i} by {n}")).collect();
        let commands: Vec<[&str; 6]> = mine.iter().map(|m| ["edit", NOTE, "--if-category", "to FIX", "--category", m]).collect();
        let runs: Vec<(&[&str], Option<&str>)> = commands.iter().map(|c| (c.as_slice(), None)).collect();
        let done = at_once(&lib, &runs);
        let mut codes: Vec<i32> = done.iter().map(code).collect();
        let winner = codes.iter().position(|c| *c == 0).expect("nobody took it");
        assert_eq!(shown(&lib, NOTE)["category"], mine[winner]);
        codes.sort_unstable();
        assert_eq!(codes, [0, 3, 3], "round {i}");
        let lost = done.iter().find(|o| code(o) == 3).unwrap();
        assert!(out(lost).is_empty() && errs(lost).contains(&format!("the prompt is in {}, not in to FIX", mine[winner])), "{}", errs(lost));
    }
    let before = shown(&lib, NOTE);
    let o = lib.run(&["edit", NOTE, "-", "--if-category", "To fix", "--json"], Some("Other text"));
    let v = json_out(&o);
    assert_eq!((code(&o), &v["changed"], &v["elsewhere"], &v["category"]), (3, &json!(false), &json!(true), &before["category"]));
    assert_eq!(shown(&lib, NOTE), before);
    assert_eq!(code(&lib.run(&["edit", NOTE, "--category", "x", "--if-category", " "], None)), 2);
    // Capital letters make no difference, with an accent too.
    assert_eq!(code(&lib.run(&["edit", NOTE, "--category", "À corriger"], None)), 0);
    assert_eq!(code(&lib.run(&["edit", NOTE, "--if-category", "à CORRIGER", "--category", "Mine"], None)), 0);
    assert_eq!(shown(&lib, NOTE)["category"], "Mine");
}

#[test]
fn an_agent_can_append_and_take_a_prompt_only_where_it_is() {
    let lib = Lib::to_write();
    let original = shown(&lib, NOTE)["text"].as_str().unwrap().to_string();
    let edit = |id: u32, more: Value| {
        let mut args = json!({ "prompt": NOTE });
        args.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
        call(id, "edit_prompt", args)
    };
    let replies = mcp_with(&lib, &["mcp", "--allow-write"], &[
        edit(1, json!({"append": "Agent: done", "if_category": "Snippets", "category": "Checked"})),
        edit(2, json!({"append": "Too late", "if_category": "Snippets"})),
        edit(3, json!({"append": "a", "text": "b"})),
        edit(4, json!({"if_category": "Checked"})),
        call(5, "show_prompt", json!({"prompt": NOTE})),
        edit(6, json!({"text": "All new"})),
    ]);
    let error = |i: usize| { assert_eq!(replies[i]["result"]["isError"], true); replies[i]["result"]["content"][0]["text"].as_str().unwrap() };
    assert_eq!(replies[0]["result"]["structuredContent"]["changed"], true, "{}", replies[0]);
    assert!(error(1).contains("the prompt is in Checked, not in Snippets"));
    assert!(error(2).contains("not both"));
    assert!(error(3).contains("give the new text"));
    let appended = format!("{original}\nAgent: done");
    assert_eq!((&replies[4]["result"]["structuredContent"]["text"], &replies[4]["result"]["structuredContent"]["category"]), (&json!(appended), &json!("Checked")));
    assert_eq!(replies[5]["result"]["isError"], false);
    // The person's text, with what the agent added, is kept once an agent replaces it.
    let versions = Database::from_path(lib.path.clone()).unwrap().get_prompt_versions(NOTE).unwrap();
    assert!(versions.iter().any(|v| v.content == appended && !v.id.starts_with("auto-")), "{versions:?}");
}

#[test]
fn moving_a_prompt_does_not_make_its_text_the_agents() {
    let lib = Lib::to_write();
    let original = shown(&lib, NOTE)["text"].as_str().unwrap().to_string();
    mcp_with(&lib, &["mcp", "--allow-write"], &[
        call(1, "edit_prompt", json!({"prompt": NOTE, "category": "Checked"})),
        call(2, "edit_prompt", json!({"prompt": NOTE, "text": "All new"})),
    ]);
    let versions = Database::from_path(lib.path.clone()).unwrap().get_prompt_versions(NOTE).unwrap();
    assert!(versions.iter().any(|v| v.content == original && !v.id.starts_with("auto-")), "{versions:?}");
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

fn ok(lib: &Lib, args: &[&str]) -> String {
    let o = lib.run(args, None);
    assert_eq!(code(&o), 0, "{args:?}: {}", errs(&o));
    out(&o).trim().to_string()
}

fn refused(lib: &Lib, args: &[&str], why: &str) {
    let before = hash(&lib.path);
    let o = lib.run(args, None);
    assert_eq!(code(&o), 2, "{args:?}: {}", out(&o));
    assert!(errs(&o).contains(why), "{args:?}: {}", errs(&o));
    assert_eq!(hash(&lib.path), before, "{args:?} changed the library");
}

/// The first word of each listed prompt.
fn listed(lib: &Lib, args: &[&str]) -> Vec<String> {
    let all: Vec<&str> = ["list", "--json"].into_iter().chain(args.iter().copied()).collect();
    let v = json_out(&lib.run(&all, None));
    v["prompts"].as_array().unwrap().iter().map(|p| p["title"].as_str().unwrap().split(' ').next().unwrap().to_string()).collect()
}

#[test]
fn contexts_are_created_renamed_filled_and_deleted_without_losing_a_prompt() {
    let lib = Lib::to_write();
    assert_eq!(ok(&lib, &["context"]), "PROMPTS  NAME\n      6  Default Context");
    ok(&lib, &["context", "create", " Client work "]);
    refused(&lib, &["context", "create", "CLIENT WORK"], "already exists");
    refused(&lib, &["context", "create", "two\nlines"], "one line");
    ok(&lib, &["edit", NOTE, "--context", "client work"]);
    let o = lib.run(&["add", "--context", "Client work"], Some("Invoice text"));
    assert_eq!(code(&o), 0, "{}", errs(&o));
    assert_eq!(shown(&lib, NOTE)["text"], "Thanks,\nThe Demo Team", "moving to a context keeps the text");
    let mut there = listed(&lib, &["--context", "Client work"]);
    there.sort();
    assert_eq!(there, ["Invoice", "Thanks,"]);
    assert_eq!(shown(&lib, NOTE)["context"], "Client work");
    refused(&lib, &["list", "--context", "Nowhere"], "no context is named 'Nowhere'; there are: Client work, Default Context");
    refused(&lib, &["edit", NOTE, "--context", "Nowhere"], "no context is named");

    ok(&lib, &["context", "rename", "Client work", "Customers"]);
    refused(&lib, &["context", "rename", "Customers", "default context"], "already exists");
    refused(&lib, &["context", "rename", "Default Context", "Other"], "cannot be renamed");
    refused(&lib, &["context", "delete", "Default Context", "--yes"], "cannot be deleted");
    refused(&lib, &["context", "delete", "customers"], "holds 2 prompts");
    let v = json_out(&lib.run(&["context", "delete", "customers", "--yes", "--json"], None));
    assert_eq!((&v["deleted"], &v["moved"]), (&json!(true), &json!(2)));
    assert_eq!(ok(&lib, &["context", "list"]), "PROMPTS  NAME\n      7  Default Context");
    ok(&lib, &["context", "create", "Empty"]);
    ok(&lib, &["context", "delete", "Empty"]); // nothing moves, so nothing to confirm
    refused(&lib, &["context", "frob"], "context takes list, create, rename or delete");
    refused(&lib, &["context", "create", "New", "name"], "in quotes");
}

#[test]
fn libraries_hold_a_prompt_once_and_removing_it_does_not_delete_it() {
    let lib = Lib::to_write();
    assert_eq!(ok(&lib, &["library"]), "There are no libraries yet.");
    ok(&lib, &["library", "create", "Review kit", "--description", "For Mondays"]);
    refused(&lib, &["library", "create", "review KIT"], "already exists");
    assert!(ok(&lib, &["library", "add", "Review kit", "review this"]).starts_with("Added to Review kit"));
    assert!(ok(&lib, &["library", "add", "review kit", "review this"]).starts_with("Already in Review kit"));
    ok(&lib, &["library", "add", "Review kit", NOTE]);
    let v = json_out(&lib.run(&["library", "list", "--json"], None));
    assert_eq!((&v["libraries"][0]["prompts"], &v["libraries"][0]["description"]), (&json!(2), &json!("For Mondays")));
    assert_eq!(listed(&lib, &["--library", "Review kit"]), ["Review", "Thanks,"]);
    refused(&lib, &["library", "remove", "Review kit", "Draft a short"], "no prompt matches");
    ok(&lib, &["library", "remove", "Review kit", "thanks"]);
    assert_eq!(listed(&lib, &["--library", "Review kit"]), ["Review"]);
    assert_eq!(listed(&lib, &[]).len(), 6);
    refused(&lib, &["library", "add", "Nothing", NOTE], "no library is named 'Nothing'; there are: Review kit");
}

#[test]
fn a_category_is_renamed_with_its_subcategories_and_never_merged_by_accident() {
    let lib = Lib::to_write();
    ok(&lib, &["edit", NOTE, "--category", "Code/Rust"]);
    ok(&lib, &["edit", "2b9a5c07-email", "--category", "Code tips"]);
    assert_eq!(ok(&lib, &["category"]), "PROMPTS  NAME\n      3  Code\n      1  Code tips\n      1  Code/Rust\n      1  Writing");
    refused(&lib, &["category", "rename", "Code", "writing"], "Writing already holds prompts");
    refused(&lib, &["category", "rename", "Nothing", "Dev"], "no prompt is in the category 'Nothing'");
    let order = listed(&lib, &["--sort", "updated", "--category", "Code"]);
    assert_eq!(ok(&lib, &["category", "rename", "code", "Dev"]), "Renamed Code to Dev: 4 prompts moved");
    assert_eq!(listed(&lib, &["--sort", "updated", "--category", "Dev"]), order, "the order of the prompts changed");
    assert_eq!(ok(&lib, &["category", "list"]), "PROMPTS  NAME\n      1  Code tips\n      3  Dev\n      1  Dev/Rust\n      1  Writing");
    ok(&lib, &["category", "rename", "Dev", "dev"]);
    ok(&lib, &["category", "rename", "Writing", "DEV", "--merge"]);
    assert_eq!(ok(&lib, &["category"]), "PROMPTS  NAME\n      1  Code tips\n      4  dev\n      1  dev/Rust", "merged under the name it had");
    refused(&lib, &["category", "rename", "dev", "Pinned"], "no category can become it");
    ok(&lib, &["edit", NOTE, "--category", "Pinned"]);
    refused(&lib, &["category", "rename", "Pinned", "Clips"], "pinned clips");
    refused(&lib, &["category", "rename", "dev", "pinned", "--merge"], "pinned clips");
}

#[test]
fn list_sorts_limits_and_says_how_many_match() {
    let lib = Lib::to_write();
    ok(&lib, &["edit", NOTE, "--category", "À corriger"]);
    assert_eq!(listed(&lib, &["--category", "à corriger"]), ["Thanks,"]);
    assert_eq!(listed(&lib, &["--sort", "updated"])[0], "Thanks,");
    assert_eq!(listed(&lib, &["--sort", "name"]), ["Draft", "Reply", "Review", "Summarise", "Thanks,", "Write"]);
    assert_eq!(listed(&lib, &["--sort", "category"]), ["Review", "Summarise", "Write", "Draft", "Reply", "Thanks,"]);
    let newest = out(&lib.run(&["add", "--json"], Some("Newest prompt")));
    ok(&lib, &["edit", NOTE, "--category", "Other"]); // the last changed, but not the last created
    assert_eq!(listed(&lib, &["--sort", "created", "--limit", "1"]), ["Newest"]);
    ok(&lib, &["delete", serde_json::from_str::<Value>(&newest).unwrap()["id"].as_str().unwrap()]);
    let db = Database::from_path(lib.path.clone()).unwrap();
    db.update_last_used("8d43e7b1-commit").unwrap();
    drop(db);
    assert_eq!(listed(&lib, &["--sort", "used"])[0], "Write");
    let v = json_out(&lib.run(&["list", "--limit", "2", "--json"], None));
    assert_eq!((&v["count"], &v["matching"], &v["prompts"][0]["context"]), (&json!(2), &json!(6), &json!("Default Context")));
    assert!(ok(&lib, &["list", "--limit", "2"]).contains("\n2 of 6 prompts."));
    assert!(ok(&lib, &["list", "--limit", "9"]).contains("\n6 prompts."));
    for (bad, why) in [(["--limit", "0"], "1 or more"), (["--limit", "few"], "needs a number"), (["--sort", "size"], "use one of: updated, created")] {
        refused(&lib, &["list", bad[0], bad[1]], why);
    }
    // An agent gets the same list.
    let replies = mcp(&lib, &[
        call(1, "list_prompts", json!({"sort": "name", "limit": 2, "context": "default context"})),
        call(2, "list_prompts", json!({"limit": "2"})),
        call(3, "list_prompts", json!({"library": "None"})),
    ]);
    let v = &replies[0]["result"]["structuredContent"];
    assert_eq!((&v["count"], &v["matching"]), (&json!(2), &json!(6)));
    assert!(v["prompts"][0]["title"].as_str().unwrap().starts_with("Draft"));
    assert_eq!(replies[1]["error"]["code"], -32602);
    assert_eq!(replies[2]["result"]["isError"], true);
}

/// Starts a command that goes on running.
fn start(lib: &Lib, args: &[&str]) -> std::process::Child {
    Command::new(BIN).args(args).env("PROMPTPRO_DB_PATH", &lib.path).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().unwrap()
}

#[test]
fn wait_prints_a_prompt_soon_after_it_arrives_and_gives_up_when_told_to() {
    let lib = Lib::to_write();
    let mut waiting = start(&lib, &["wait", "--category", "to FIX", "--timeout", "30"]);
    std::thread::sleep(std::time::Duration::from_millis(1200));
    assert!(waiting.try_wait().unwrap().is_none(), "it did not wait");
    ok(&lib, &["edit", "2b9a5c07-email", "--category", "Elsewhere"]);
    let moved = std::time::Instant::now();
    ok(&lib, &["edit", NOTE, "--category", "To fix"]);
    let o = waiting.wait_with_output().unwrap();
    assert!(moved.elapsed().as_secs_f64() < 3.0, "{:?}", moved.elapsed());
    assert_eq!((code(&o), out(&o)), (0, out(&lib.run(&["show", NOTE], None))));

    // One that is there is printed at once, the longest unchanged first, and is not moved.
    ok(&lib, &["edit", "2b9a5c07-email", "--category", "To fix"]);
    let v = json_out(&lib.run(&["wait", "--category", "To fix", "--context", "default context", "--json"], None));
    assert_eq!((&v["id"], &v["category"]), (&json!(NOTE), &json!("To fix")));

    let before = hash(&lib.path);
    let begun = std::time::Instant::now();
    let o = lib.run(&["wait", "--category", "Nothing", "--timeout", "1"], None);
    assert_eq!((code(&o), out(&o).as_str()), (4, ""));
    assert!(errs(&o).contains("no prompt came in 1 second\n") && (1.0..3.0).contains(&begun.elapsed().as_secs_f64()), "{}", errs(&o));
    assert_eq!(code(&lib.run(&["wait", "--category", "Nothing", "--timeout", "0"], None)), 4);
    assert_eq!(hash(&lib.path), before, "waiting changed the library");
    refused(&lib, &["wait"], "name the category or the context");
    refused(&lib, &["wait", "--context", "Nowhere", "--timeout", "1"], "no context is named");
    refused(&lib, &["wait", "--take", "Fixing", "--timeout", "1"], "name the category it is taken from");
    refused(&lib, &["wait", "--category", "To fix", "--take", "to fix"], "is the one it is taken from");
    refused(&lib, &["wait", "--category", "To fix", "--timeout", "soon"], "whole number of seconds");
}

#[test]
fn each_prompt_goes_to_one_of_those_that_wait_to_take_it() {
    let lib = Lib::to_write();
    let waiting: Vec<_> = (0..4).map(|_| start(&lib, &["wait", "--category", "To fix", "--take", "Fixing", "--timeout", "30", "--json"])).collect();
    std::thread::sleep(std::time::Duration::from_millis(300));
    let cards: Vec<String> = (0..4).map(|i| format!("Card {i}")).collect();
    for c in &cards {
        assert_eq!(code(&lib.run(&["add", "--category", "To fix"], Some(c))), 0);
    }
    let mut got: Vec<String> = waiting
        .into_iter()
        .map(|w| {
            let o = w.wait_with_output().unwrap();
            assert_eq!(code(&o), 0, "{}", errs(&o));
            let v = json_out(&o);
            assert_eq!(v["category"], "Fixing");
            v["title"].as_str().unwrap().to_string()
        })
        .collect();
    got.sort();
    assert_eq!(got, cards, "each card goes to one of them");
}

/// An MCP server that a test talks to message by message.
struct Agent {
    server: std::process::Child,
    replies: std::sync::mpsc::Receiver<Value>,
}

impl Agent {
    fn new(lib: &Lib) -> Self {
        let mut server = Command::new(BIN)
            .args(["mcp", "--allow-write"])
            .env("PROMPTPRO_DB_PATH", &lib.path)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        let (send, replies) = std::sync::mpsc::channel();
        let out = std::io::BufReader::new(server.stdout.take().unwrap());
        std::thread::spawn(move || {
            use std::io::BufRead;
            out.lines().map_while(Result::ok).for_each(|l| drop(send.send(serde_json::from_str(&l).unwrap())));
        });
        Agent { server, replies }
    }

    fn say(&mut self, message: Value) {
        writeln!(self.server.stdin.as_mut().unwrap(), "{message}").unwrap();
    }

    fn hear(&self, seconds: u64) -> Option<Value> {
        self.replies.recv_timeout(std::time::Duration::from_secs(seconds)).ok()
    }
}

#[test]
fn a_waiting_agent_keeps_nobody_waiting_and_takes_nothing_once_it_is_gone() {
    let lib = Lib::to_write();
    let category = |of: &Value| shown(&lib, of["result"]["structuredContent"]["id"].as_str().unwrap())["category"].clone();
    let mut agent = Agent::new(&lib);
    let wait = |id| call(id, "wait_for_prompt", json!({"category": "To fix", "take": "Fixing", "seconds": 40}));

    // On one connection, a call made during a wait is answered at once, and can be what ends the wait.
    agent.say(wait(1));
    agent.say(json!({"jsonrpc": "2.0", "id": 2, "method": "ping"}));
    assert_eq!(agent.hear(5).unwrap()["id"], 2);
    agent.say(call(3, "add_prompt", json!({"text": "First card", "category": "To fix"})));
    let (a, b) = (agent.hear(5).unwrap(), agent.hear(5).unwrap());
    let waited = if a["id"] == 1 { a } else { b };
    assert_eq!((&waited["id"], &waited["result"]["structuredContent"]["title"]), (&json!(1), &json!("First card")));
    assert_eq!(category(&waited), "Fixing");

    // A cancelled wait takes nothing and answers nothing; one that goes on still gets the card.
    agent.say(wait(4));
    agent.say(json!({"jsonrpc": "2.0", "method": "notifications/cancelled", "params": {"requestId": 4}}));
    agent.say(call(5, "add_prompt", json!({"text": "Second card", "category": "To fix"})));
    let added = agent.hear(5).unwrap();
    assert_eq!(added["id"], 5);
    assert_eq!(agent.hear(2), None, "the cancelled wait answered");
    assert_eq!(category(&added), "To fix");
    agent.say(wait(6));
    assert_eq!(agent.hear(5).unwrap()["result"]["structuredContent"]["title"], "Second card");

    // A client that goes away leaves no wait behind.
    agent.say(wait(7));
    agent.say(json!({"jsonrpc": "2.0", "id": 8, "method": "ping"}));
    assert_eq!(agent.hear(5).unwrap()["id"], 8);
    let gone = std::time::Instant::now();
    drop(agent.server.stdin.take());
    assert!(agent.server.wait().unwrap().success());
    assert!(gone.elapsed().as_secs_f64() < 3.0, "the server went on for {:?}", gone.elapsed());
}

#[test]
fn waits_outlast_a_locked_library_and_a_cancelled_one_takes_nothing_from_it() {
    let lib = Lib::to_write();
    let mut agent = Agent::new(&lib);
    for id in 1..=2 {
        agent.say(call(id, "wait_for_prompt", json!({"category": "To fix", "take": "Fixing", "seconds": 40})));
    }
    agent.say(json!({"jsonrpc": "2.0", "id": 3, "method": "ping"}));
    assert_eq!(agent.hear(5).unwrap()["id"], 3);
    let db = Database::from_path(lib.path.clone()).unwrap();
    // The card is there and the library locked. A wait that looks between the two gets it: then try again.
    let held = (0..5).any(|_| {
        let id = json_out(&lib.run(&["add", "--category", "To fix", "--json"], Some("Card")))["id"].as_str().unwrap().to_string();
        let held = db.write_alone(|| -> anyhow::Result<bool> {
            if !db.get_prompts()?.iter().any(|p| p.id == id && p.category == "To fix") {
                return Ok(false);
            }
            std::thread::sleep(std::time::Duration::from_millis(1200));
            agent.say(json!({"jsonrpc": "2.0", "id": 4, "method": "ping"}));
            assert_eq!(agent.hear(1).expect("a ping is answered while the library is locked")["id"], 4);
            agent.say(json!({"jsonrpc": "2.0", "method": "notifications/cancelled", "params": {"requestId": 1}}));
            std::thread::sleep(std::time::Duration::from_millis(500));
            Ok(true)
        });
        if !held.as_ref().unwrap() {
            let taken = agent.hear(5).unwrap()["id"].as_u64().unwrap();
            agent.say(call(taken as u32, "wait_for_prompt", json!({"category": "To fix", "take": "Fixing", "seconds": 40})));
        }
        held.unwrap()
    });
    assert!(held);
    let got = agent.hear(5).unwrap();
    assert_eq!((&got["id"], &got["result"]["structuredContent"]["category"]), (&json!(2), &json!("Fixing")), "{got}");
    assert_eq!(agent.hear(1), None, "the cancelled wait answered");
}

#[test]
fn a_locked_library_is_never_taken_for_one_without_a_prompt() {
    let lib = Lib::to_write();
    ok(&lib, &["edit", NOTE, "--category", "To fix"]);
    let locked = rusqlite::Connection::open(&lib.path).unwrap();
    let mut agent = Agent::new(&lib);
    locked.execute_batch("BEGIN EXCLUSIVE").unwrap();
    let begun = std::time::Instant::now();
    // Both start while the library is locked: one has no time to look twice, the other is a tool call.
    let once = start(&lib, &["wait", "--category", "To fix", "--timeout", "0", "--json"]);
    agent.say(call(1, "wait_for_prompt", json!({"category": "To fix", "take": "Fixing", "seconds": 1})));
    agent.say(json!({"jsonrpc": "2.0", "id": 2, "method": "ping"}));
    assert_eq!(agent.hear(1).expect("a ping is answered while the library is locked")["id"], 2);
    let gave_up = agent.hear(5).unwrap();
    assert_eq!((&gave_up["id"], &gave_up["result"]["isError"]), (&json!(1), &json!(true)), "{gave_up}");
    agent.say(call(3, "wait_for_prompt", json!({"category": "To fix", "take": "Fixing", "seconds": 40})));
    assert_eq!(agent.hear(1), None);
    assert!(begun.elapsed().as_secs_f64() < 4.0, "the lock was held too long for this test: {:?}", begun.elapsed());
    locked.execute_batch("COMMIT").unwrap();
    let o = once.wait_with_output().unwrap();
    assert_eq!((code(&o), json_out(&o)["id"].clone()), (0, json!(NOTE)));
    assert_eq!(agent.hear(5).unwrap()["result"]["structuredContent"]["id"], NOTE);
}

/// Opening the library a second time in a process once dropped the lock that its first connection held.
#[test]
fn opening_the_library_again_keeps_the_lock_of_a_write_under_way() {
    let lib = Lib::to_write();
    let db = Database::from_path(lib.path.clone()).unwrap();
    db.write_alone(|| -> anyhow::Result<()> {
        let _ = Database::from_path(lib.path.clone());
        let o = lib.run(&["add"], Some("Written in between"));
        assert_ne!(code(&o), 0, "another process wrote during the transaction");
        Ok(())
    })
    .unwrap();
}

#[test]
fn an_agent_can_wait_look_back_restore_and_mark_a_favourite() {
    let lib = Lib::to_write();
    let original = shown(&lib, NOTE)["text"].clone();
    let content = |r: &Value| r["result"]["structuredContent"].clone();
    let mut replies = mcp_with(&lib, &["mcp", "--allow-write"], &[
        call(1, "wait_for_prompt", json!({"category": "Snippets", "take": "Mine"})),
        call(2, "edit_prompt", json!({"prompt": NOTE, "text": "Agent one"})),
        call(3, "edit_prompt", json!({"prompt": NOTE, "text": "Agent two"})),
        call(4, "prompt_history", json!({"prompt": NOTE})),
        call(5, "prompt_history", json!({"prompt": NOTE, "version": 1})),
        call(6, "restore_prompt", json!({"prompt": NOTE, "version": 1})),
        call(7, "favorite_prompt", json!({"prompt": NOTE})),
        call(8, "show_prompt", json!({"prompt": NOTE})),
        call(9, "favorite_prompt", json!({"prompt": NOTE, "favorite": false})),
        call(10, "wait_for_prompt", json!({"category": "Snippets", "seconds": 1})),
        call(11, "wait_for_prompt", json!({"category": "Snippets", "seconds": 600})),
        call(12, "restore_prompt", json!({"prompt": NOTE, "version": 99})),
        call(13, "restore_prompt", json!({"prompt": NOTE})),
        call(14, "edit_prompt", json!({"prompt": NOTE, "text": "Agent three"})),
    ]);
    replies.sort_by_key(|r| r["id"].as_u64()); // a wait answers when it ends
    let v = content(&replies[0]);
    assert_eq!((&v["found"], &v["id"], &v["category"]), (&json!(true), &json!(NOTE), &json!("Mine")));
    let versions = content(&replies[3])["versions"].clone();
    assert_eq!((&versions[0]["first_line"], &versions[1]["first_line"], &versions[1]["note"]), (&json!("Agent one"), &json!("Thanks,"), &json!("Before an agent changed it")));
    assert!(versions[0]["text"].is_null(), "the list holds no full texts");
    assert_eq!(content(&replies[4])["text"], original);
    assert_eq!(content(&replies[5])["changed"], true);
    assert_eq!((&content(&replies[7])["text"], &content(&replies[7])["favorite"]), (&original, &json!(true)));
    assert_eq!(content(&replies[8])["favorite"], false);
    assert_eq!(content(&replies[9])["found"], false);
    assert_eq!(replies[10]["result"]["isError"], true);
    assert_eq!(replies[11]["result"]["isError"], true);
    assert_eq!(replies[12]["error"]["code"], -32602);
    let kept = Database::from_path(lib.path.clone()).unwrap().get_prompt_versions(NOTE).unwrap();
    assert!(kept.iter().any(|v| json!(v.content) == original && !v.id.starts_with("auto-")), "{kept:?}");

    // Without --allow-write it can look back and wait, and nothing more.
    let lib = Lib::new();
    let replies = mcp(&lib, &[
        call(1, "wait_for_prompt", json!({"category": "Snippets"})),
        call(2, "prompt_history", json!({"prompt": NOTE})),
        call(3, "wait_for_prompt", json!({"category": "Snippets", "take": "Mine"})),
        call(4, "restore_prompt", json!({"prompt": NOTE, "version": 1})),
        call(5, "favorite_prompt", json!({"prompt": NOTE})),
    ]);
    assert_eq!((content(&replies[0])["found"].clone(), content(&replies[1])["versions"].clone()), (json!(true), json!([])));
    for r in &replies[2..] {
        assert_eq!(r["error"]["code"], -32602, "{r}");
    }
}

#[test]
fn a_backup_is_a_whole_library_next_to_the_one_it_copies() {
    let lib = Lib::to_write();
    Database::from_path(lib.path.clone()).unwrap().set_setting("prompt_files", r#"{"folder":"/somewhere","indexed_folder":null,"index":{}}"#).unwrap();
    let before = hash(&lib.path);
    assert!(ok(&lib, &["backup", "--list"]).contains("no backups yet"));
    let file = PathBuf::from(ok(&lib, &["backup"]).trim());
    assert_eq!(file.parent(), lib.path.parent().map(|p| p.join("backups")).as_deref());
    let second = json_out(&lib.run(&["backup", "--json"], None))["file"].as_str().unwrap().to_string();
    assert_ne!(Path::new(&second), file, "two in one second");
    let v = json_out(&lib.run(&["backup", "--list", "--json"], None));
    assert_eq!((&v["count"], &v["backups"][0]["file"]), (&json!(2), &json!(second)));
    assert_eq!(hash(&lib.path), before, "a backup changed the library");
    let list = |path: &Path| out(&run_with(Some(path), &["list", "--json"], None));
    assert_eq!(list(&file), list(&lib.path));
    assert_eq!(Database::from_path(file).unwrap().get_setting("prompt_files").unwrap(), None, "a restored backup must not sync at once");
    for n in 10..30 {
        std::fs::write(lib.path.with_file_name("backups").join(format!("promptpro-2020-01-{n}-120000.db")), "").unwrap();
    }
    ok(&lib, &["backup"]);
    let kept = json_out(&lib.run(&["backup", "--list", "--json"], None));
    assert_eq!(kept["count"], 14);
    let daily = lib.path.with_file_name("backups").join("promptpro-2020-01-01.db");
    std::fs::write(&daily, "").unwrap();
    ok(&lib, &["backup"]);
    assert!(daily.exists(), "a backup made by hand removed a daily one");
    refused(&lib, &["backup", "somewhere.db"], "backup does not take somewhere.db");
}

#[test]
fn a_backup_never_costs_another_and_what_is_left_of_one_is_not_taken_for_one() {
    let lib = Lib::to_write();
    let dir = lib.path.with_file_name("backups");
    let count = |lib: &Lib| json_out(&lib.run(&["backup", "--list", "--json"], None))["count"].as_u64().unwrap();
    std::fs::create_dir(&dir).unwrap();
    // Files of the person's own, a backup that was cut off, and more recent dates than today's.
    for n in 0..20 {
        std::fs::write(dir.join(format!("promptpro-work{n}.db")), "mine").unwrap();
        std::fs::write(dir.join(format!("promptpro-2999-01-{}-120000.db", n + 10)), "").unwrap();
    }
    std::fs::write(dir.join("unfinished-promptpro-1"), "half").unwrap();
    let made: Vec<_> = (0..3).map(|_| start(&lib, &["backup"])).collect();
    for m in made {
        let o = m.wait_with_output().unwrap();
        assert_eq!(code(&o), 0, "{}", errs(&o));
        let file = PathBuf::from(out(&o).trim());
        #[cfg(unix)]
        if file.exists() {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(std::fs::metadata(&file).unwrap().permissions().mode() & 0o777, 0o600);
        }
    }
    let last = PathBuf::from(ok(&lib, &["backup"]));
    assert!(last.exists(), "the new backup was removed for old ones");
    assert_eq!(count(&lib), 15);
    assert!((0..20).all(|n| dir.join(format!("promptpro-work{n}.db")).exists()));
    let unfinished = std::fs::read_dir(&dir).unwrap().filter(|e| e.as_ref().unwrap().file_name().to_string_lossy().starts_with("unfinished")).count();
    assert_eq!(unfinished, 1, "only the one from before");

    // Another library in the same folder has backups of its own.
    let other = lib.path.with_file_name("team.db");
    std::fs::copy(&lib.path, &other).unwrap();
    let file = PathBuf::from(out(&run_with(Some(&other), &["backup"], None)).trim());
    assert_eq!(file.parent(), Some(lib.path.with_file_name("team.db-backups").as_path()));
    assert_eq!(count(&lib), 15);
}

#[test]
fn a_checkpoint_is_kept_with_its_note_through_later_edits() {
    let lib = Lib::to_write();
    let text = shown(&lib, NOTE)["text"].clone();
    assert_eq!(ok(&lib, &["checkpoint", NOTE, "--note", "  Before the rewrite "]), "Saved version 1: Thanks,");
    let db = Database::from_path(lib.path.clone()).unwrap();
    let prompt = db.get_prompts().unwrap().into_iter().find(|p| p.id == NOTE).unwrap();
    for n in 0..60 {
        db.update_prompt(&Prompt { text: format!("Edit {n}"), ..prompt.clone() }).unwrap();
    }
    let history = json_out(&lib.run(&["history", NOTE, "--json"], None));
    let versions = history["versions"].as_array().unwrap();
    let kept = versions.iter().find(|v| v["note"] == "Before the rewrite").expect("the checkpoint is kept");
    assert_eq!(kept["version"], 1);
    ok(&lib, &["restore", NOTE, "1"]);
    assert_eq!(shown(&lib, NOTE)["text"], text);
    let v = json_out(&lib.run(&["checkpoint", NOTE, "--json"], None));
    assert_eq!((&v["id"], &v["note"]), (&json!(NOTE), &Value::Null));
    refused(&lib, &["checkpoint"], "needs a prompt");
    refused(&lib, &["checkpoint", NOTE, "--note"], "needs a value");
    refused(&lib, &["checkpoint", NOTE, "a", "note"], "does not take a");
}

#[test]
fn clips_are_pinned_listed_and_unpinned_as_the_app_does() {
    let lib = Lib::to_write();
    let before = Database::from_path(lib.path.clone()).unwrap().get_pins().unwrap().len();
    assert_eq!(code(&lib.run(&["pin", "add"], Some("First clip\nmore\n"))), 0);
    assert_eq!(out(&lib.run(&["pin", "add", "-"], Some("Second clip\n"))), "Pinned: Second clip\n");
    assert_eq!(out(&lib.run(&["pin", "add"], Some("Second clip"))), "Pinned already: Second clip\n");
    let v = json_out(&lib.run(&["pin", "--json"], None));
    assert_eq!((&v["count"], &v["pins"][0], &v["pins"][1]), (&json!(before + 2), &json!("Second clip"), &json!("First clip\nmore")));
    assert_eq!(ok(&lib, &["pin", "list"]).lines().next(), Some("0  Second clip"));
    let o = lib.run(&["pin", "add"], Some("key AKIAIOSFODNN7EXAMPLE"));
    assert!(code(&o) == 0 && errs(&o).contains("secret"), "{}", errs(&o));
    ok(&lib, &["pin", "remove", "0"]);
    assert_eq!(ok(&lib, &["pin", "remove", "0"]), "Unpinned: Second clip");
    assert_eq!(json_out(&lib.run(&["pin", "--json"], None))["pins"][0], "First clip\nmore");
    refused(&lib, &["pin", "remove", "99"], "no pinned clip 99");
    refused(&lib, &["pin", "remove", "First"], "no pinned clip First");
    refused(&lib, &["pin", "remove"], "takes one number");
    refused(&lib, &["pin", "all"], "pin takes list, add or remove");
    let o = lib.run(&["pin", "add"], Some("  \n"));
    assert_eq!(code(&o), 2);
}

#[test]
fn the_inbox_is_listed_saved_trashed_and_restored_and_no_agent_tool_offers_it() {
    let lib = Lib::to_write();
    assert_eq!(ok(&lib, &["inbox"]), "The Inbox is empty.");
    let db = Database::from_path(lib.path.clone()).unwrap();
    db.capture_inbox("Meeting notes\nBring the plan", Some("Notes")).unwrap();
    db.capture_inbox("Shipping \u{1b}[2Jaddress", None).unwrap();
    db.capture_inbox_image("Image 40×30", "a.png", Some("Preview")).unwrap();
    let ids: Vec<String> = db.list_inbox(false, 9).unwrap().into_iter().map(|i| i.id).collect();
    drop(db);
    let listed = ok(&lib, &["inbox"]);
    assert!(listed.lines().count() == 3 && listed.contains("Image 40×30") && !listed.contains('\u{1b}'), "{listed}");
    assert!(ok(&lib, &["inbox", "list", "--limit", "1"]).ends_with("1 of 3 shown"));
    assert_eq!(ok(&lib, &["inbox", "show", "meeting"]), "Meeting notes\nBring the plan");
    assert_eq!(json_out(&lib.run(&["inbox", "show", &ids[0], "--json"], None))["picture"], true);

    let id = ok(&lib, &["inbox", "save", "meeting", "--category", "Work"]);
    let p = shown(&lib, id.trim());
    assert_eq!((&p["text"], &p["category"]), (&json!("Meeting notes\nBring the plan"), &json!("Work")));
    let id = ok(&lib, &["inbox", "save", &ids[2][..8]]);
    assert_eq!(shown(&lib, id.trim())["category"], "Inbox");
    refused(&lib, &["inbox", "save", "image"], "Pictures can't be saved");

    ok(&lib, &["inbox", "delete", "meeting"]);
    assert_eq!(json_out(&lib.run(&["inbox", "--json"], None))["count"], 2);
    let trash = json_out(&lib.run(&["inbox", "--trash", "--json"], None));
    assert_eq!((&trash["count"], &trash["items"][0]["in_trash"]), (&json!(1), &json!(true)));
    refused(&lib, &["inbox", "delete", "meeting"], "no Inbox item matches");
    ok(&lib, &["inbox", "restore", "meeting"]);
    assert_eq!(json_out(&lib.run(&["inbox", "--json"], None))["count"], 3);
    refused(&lib, &["inbox", "delete", "e"], "matches 3 Inbox items");
    refused(&lib, &["inbox", "empty"], "not empty");
    refused(&lib, &["inbox", "show", "meeting", "--category", "x"], "does not take --category");
    refused(&lib, &["inbox", "--limit", "0"], "above 0");

    let replies = mcp_with(&lib, &["mcp", "--allow-write"], &[json!({"jsonrpc": "2.0", "id": 1, "method": "tools/list"})]);
    let names = tool_names(&replies[0]);
    assert!(!names.iter().any(|n| n.contains("inbox")), "{names:?}");

    // A library from before pictures, and one from before the Inbox.
    let old = rusqlite::Connection::open(&lib.path).unwrap();
    old.execute_batch("ALTER TABLE inbox DROP COLUMN image").unwrap();
    refused(&lib, &["inbox"], "any command that changes it");
    assert_eq!(code(&lib.run(&["add"], Some("Brings it up to date"))), 0);
    assert_eq!(json_out(&lib.run(&["inbox", "--json"], None))["count"], 3);
    old.execute_batch("DROP TABLE inbox").unwrap();
    assert_eq!(ok(&lib, &["inbox"]), "The Inbox is empty.");
}

#[test]
fn importing_a_large_library_does_not_read_it_again_for_each_prompt() {
    let lib = Lib::to_write();
    let export = |n: usize| {
        let prompts: Vec<Value> = (0..n)
            .map(|i| json!({"id": format!("made-up-{i}"), "user_id": "local", "text": format!("Prompt {i} about {{{{topic}}}}"), "category": "Bulk", "context_id": "default",
                "created_at": "2026-01-01T00:00:00Z", "updated_at": "2026-01-01T00:00:00Z", "is_favorite": false, "last_used": null}))
            .chain([json!({"id": "zz-includes", "user_id": "local", "text": "{{include:made-up-0}} [AUTOSUBMIT]", "category": "Bulk", "context_id": "default",
                "created_at": "2026-01-01T00:00:00Z", "updated_at": "2026-01-01T00:00:00Z", "is_favorite": false, "last_used": null})])
            .collect();
        json!({"format": "promptpro-export", "version": 1, "exported_at": "2026-01-01T00:00:00Z", "contexts": [], "prompts": prompts}).to_string()
    };
    let time = |n: usize| {
        let begun = std::time::Instant::now();
        let v = json_out(&lib.run(&["import", "--dry-run", "--json"], Some(&export(n))));
        assert_eq!((&v["added"], &v["needs_permission"]), (&json!(n + 1), &json!(1)));
        begun.elapsed().as_secs_f64()
    };
    let (small, large) = (time(100), time(600));
    assert!(large < small * 12.0, "six times the prompts took {:.1} times as long ({small:.2} s, {large:.2} s)", large / small);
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

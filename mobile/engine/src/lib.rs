//! The part of PromptPro the phone shares with the desktop app: the same source files for filling blanks,
//! finding secrets and reading a prompt file. The app calls `promptpro_call` with one JSON object and gets one back.
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::ffi::{c_char, CStr, CString};

pub mod db;
mod permissions;
#[path = "../../../src-tauri/src/prompt_file.rs"]
mod prompt_file;
#[allow(dead_code)]
#[path = "../../../src-tauri/src/resolver.rs"]
mod resolver;

use resolver::{extract_variable_specs, needs_clipboard, parse_variable_spec, preview_template_context, secret_findings};

#[derive(Deserialize)]
#[serde(tag = "call", rename_all = "lowercase")]
enum Request {
    /// Reads files of the folder: `[{ "name", "content" }]`.
    Read { files: Vec<File> },
    /// Fills a prompt's blanks. `prompts` are the folder's prompts, for `{{include:...}}`.
    Fill {
        text: String,
        #[serde(default)]
        values: HashMap<String, String>,
        #[serde(default)]
        clipboard: String,
        #[serde(default)]
        prompts: Vec<Included>,
    },
}

#[derive(Deserialize)]
struct File {
    name: String,
    content: String,
}

#[derive(Deserialize)]
struct Included {
    id: String,
    category: String,
    text: String,
}

fn uses_clipboard(text: &str) -> bool {
    let named = |s: &str| parse_variable_spec(s).is_some_and(|v| v.name.eq_ignore_ascii_case("selection"));
    needs_clipboard(text)
        || text.to_uppercase().contains("[SELECTION]")
        || text.split("{{").skip(1).filter_map(|t| t.split_once("}}")).any(|(inside, _)| named(inside))
}

fn read(file: File) -> Value {
    let p = prompt_file::parse(&file.content);
    let title = p.text.lines().map(str::trim).find(|l| !l.is_empty()).unwrap_or("").to_string();
    let blanks: Vec<Value> = extract_variable_specs(&p.text)
        .into_iter()
        .filter(|s| !s.raw.trim().to_lowercase().starts_with("file:"))
        .map(|s| json!({ "name": s.name, "default": s.default_value, "options": s.options }))
        .collect();
    json!({
        "id": p.id.unwrap_or_else(|| file.name.clone()),
        "file": file.name,
        "title": title,
        "category": p.category.unwrap_or_default(),
        "favorite": p.favorite.unwrap_or(false),
        "usesClipboard": uses_clipboard(&p.text),
        "blanks": blanks,
        "text": p.text,
    })
}

fn fill(text: &str, values: &HashMap<String, String>, clipboard: String, prompts: Vec<Included>) -> Value {
    let db = db::Database::new(prompts.into_iter().map(|p| db::Prompt { id: p.id, text: p.text, category: p.category }).collect());
    let queue = [clipboard.clone()];
    let res = preview_template_context(text, values, Some(&clipboard), Some(&queue), Some(&db), None, None, None);
    let mut secrets: Vec<String> = Vec::new();
    for f in secret_findings(&res.text) {
        if !secrets.contains(&f.kind) {
            secrets.push(f.kind);
        }
    }
    let mut files = res.file_reads;
    files.extend(res.file_writes);
    json!({ "text": res.text, "badDates": res.bad_dates, "files": files, "secrets": secrets })
}

/// Answers one request. A request that cannot be read, or a fault inside, gives `{ "error": ... }`.
pub fn call(request: &str) -> String {
    let answer = std::panic::catch_unwind(|| match serde_json::from_str::<Request>(request) {
        Ok(Request::Read { files }) => json!({ "prompts": files.into_iter().map(read).collect::<Vec<_>>() }),
        Ok(Request::Fill { text, values, clipboard, prompts }) => fill(&text, &values, clipboard, prompts),
        Err(e) => json!({ "error": e.to_string() }),
    });
    answer.unwrap_or_else(|_| json!({ "error": "this prompt could not be read" })).to_string()
}

/// # Safety
/// `request` must be null or a string that ends with a zero byte. Give the answer back to `promptpro_free`.
#[no_mangle]
pub unsafe extern "C" fn promptpro_call(request: *const c_char) -> *mut c_char {
    let text = if request.is_null() { "" } else { CStr::from_ptr(request).to_str().unwrap_or("") };
    CString::new(call(text)).unwrap_or_default().into_raw()
}

/// # Safety
/// `answer` must be null or come from `promptpro_call`, and is used up here.
#[no_mangle]
pub unsafe extern "C" fn promptpro_free(answer: *mut c_char) {
    if !answer.is_null() {
        drop(CString::from_raw(answer));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ask(request: Value) -> Value {
        serde_json::from_str(&call(&request.to_string())).unwrap()
    }

    #[test]
    fn a_synced_file_is_read_with_its_blanks_and_a_plain_file_is_all_prompt() {
        let a = ask(json!({ "call": "read", "files": [
            { "name": "mail-1.md", "content": "---\nid: 1\ncategory: Writing\ncontext: c\nfavorite: true\ntitle: x\n---\n\nMail to {{who}}\n{{tone:Short|Long=Short}} {{date}} {{file:/etc/hosts}}\n" },
            { "name": "plain.md", "content": "Sum up {{clipboard}}" }] }));
        let p = &a["prompts"][0];
        assert_eq!((p["id"].as_str(), p["category"].as_str(), p["favorite"].as_bool()), (Some("1"), Some("Writing"), Some(true)));
        assert_eq!(p["title"], "Mail to {{who}}");
        assert_eq!(p["blanks"], json!([{ "name": "who", "default": null, "options": [] }, { "name": "tone", "default": "Short", "options": ["Short", "Long"] }]));
        assert_eq!(p["usesClipboard"], false);
        let q = &a["prompts"][1];
        assert_eq!((q["id"].as_str(), q["usesClipboard"].as_bool(), q["text"].as_str()), (Some("plain.md"), Some(true), Some("Sum up {{clipboard}}")));
    }

    #[test]
    fn blanks_the_clipboard_and_an_included_prompt_are_filled_in() {
        let a = ask(json!({ "call": "fill", "text": "{{include:Rules}} Mail to {{who|upper}}: {{clipboard}}", "values": { "who": "ada" },
            "clipboard": "hello", "prompts": [{ "id": "9", "category": "Rules", "text": "Be brief." }] }));
        assert_eq!(a["text"], "Be brief. Mail to ADA: hello");
        assert_eq!(a["secrets"], json!([]));
    }

    #[test]
    fn no_file_is_read_or_written_and_a_secret_is_named() {
        let dir = tempfile::tempdir().unwrap();
        let (input, output) = (dir.path().join("in.txt"), dir.path().join("out.txt"));
        std::fs::write(&input, "FILE BODY").unwrap();
        let a = ask(json!({ "call": "fill", "text": format!("{{{{file:{}}}}} [TOTEXTFILE=\"{}\"] password=hunter2", input.display(), output.display()) }));
        assert!(!a["text"].as_str().unwrap().contains("FILE BODY"));
        assert!(!output.exists());
        assert_eq!(a["files"].as_array().unwrap().len(), 2);
        assert_eq!(a["secrets"].as_array().unwrap().len(), 1);
    }

    #[test]
    fn a_request_that_makes_no_sense_gives_an_error_not_a_crash() {
        assert!(ask(json!({ "call": "delete" }))["error"].is_string());
        unsafe {
            let p = promptpro_call(std::ptr::null());
            assert!(CStr::from_ptr(p).to_str().unwrap().contains("error"));
            promptpro_free(p);
            promptpro_free(std::ptr::null_mut());
        }
    }
}

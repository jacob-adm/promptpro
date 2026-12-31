use anyhow::Result;
use arboard::Clipboard;
use promptpro_lib::db::{Database, Prompt};
use promptpro_lib::resolver::*;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::{self, Read, Write};
use uuid::Uuid;

#[derive(Debug, Deserialize)]
#[serde(tag = "type")]
enum HostRequest {
    #[serde(rename = "ping")]
    Ping,
    #[serde(rename = "list_prompts")]
    ListPrompts {
        category: Option<String>,
        query: Option<String>,
    },
    #[serde(rename = "get_prompt")]
    GetPrompt { id: String },
    #[serde(rename = "save_prompt")]
    SavePrompt {
        id: Option<String>,
        text: String,
        category: Option<String>,
        context_id: Option<String>,
    },
    #[serde(rename = "delete_prompt")]
    DeletePrompt { id: String },
    #[serde(rename = "toggle_favorite")]
    ToggleFavorite { id: String },
    #[serde(rename = "update_last_used")]
    UpdateLastUsed { id: String },
    #[serde(rename = "get_categories")]
    GetCategories,
    #[serde(rename = "resolve_template")]
    ResolveTemplate {
        text: String,
        variables: Option<HashMap<String, String>>,
        selection: Option<String>,
        #[serde(default)]
        clipboard: Option<String>,
        #[serde(default)]
        clip_queue: Option<Vec<String>>,
        #[serde(default)]
        page_url: Option<String>,
        #[serde(default)]
        page_title: Option<String>,
        #[serde(default)]
        active_domain: Option<String>,
    },
    #[serde(rename = "copy_to_clipboard")]
    CopyToClipboard { text: String },
    #[serde(rename = "get_clipboard")]
    GetClipboard,
    #[serde(rename = "get_theme")]
    GetTheme,
    #[serde(rename = "set_theme")]
    SetTheme { theme: String },
}

#[derive(Debug, Serialize, Deserialize)]
struct PromptSummary {
    id: String,
    text: String,
    category: String,
    is_favorite: bool,
    last_used: Option<String>,
    variables: Vec<String>,
    #[serde(default)]
    variable_specs: Vec<VariableSpec>,
    // The extension keeps these for its export file, where they decide what an import replaces.
    context_id: String,
    created_at: String,
    updated_at: String,
}

impl From<Prompt> for PromptSummary {
    fn from(p: Prompt) -> Self {
        Self {
            variables: extract_variables(&p.text),
            variable_specs: extract_variable_specs(&p.text),
            id: p.id,
            text: p.text,
            category: p.category,
            is_favorite: p.is_favorite,
            last_used: p.last_used.map(|d| d.to_rfc3339()),
            context_id: p.context_id,
            created_at: p.created_at.to_rfc3339(),
            updated_at: p.updated_at.to_rfc3339(),
        }
    }
}

#[derive(Debug, Serialize, Deserialize)]
struct HostResponse {
    status: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    data: Option<serde_json::Value>,
}

impl HostResponse {
    fn ok(data: serde_json::Value) -> Self {
        Self {
            status: "ok".to_string(),
            error: None,
            data: Some(data),
        }
    }

    fn error(msg: impl Into<String>) -> Self {
        Self {
            status: "error".to_string(),
            error: Some(msg.into()),
            data: None,
        }
    }
}

fn handle_request(req: HostRequest, db: &Database) -> HostResponse {
    match req {
        HostRequest::GetTheme => match db.get_theme() {
            Ok(theme) => HostResponse::ok(serde_json::json!({ "theme": theme })),
            Err(e) => HostResponse::error(e.to_string()),
        },

        HostRequest::SetTheme { theme } => match db.set_theme(&theme) {
            Ok(()) => HostResponse::ok(serde_json::json!({ "theme": theme })),
            Err(e) => HostResponse::error(e.to_string()),
        },

        HostRequest::Ping => HostResponse::ok(serde_json::json!({
            "app": "PromptPro Native Host",
            "version": "1.0.0",
            "os": std::env::consts::OS,
            "pid": std::process::id()
        })),

        HostRequest::ListPrompts { category, query } => {
            match db.get_prompts() {
                Ok(prompts) => {
                    let filtered: Vec<PromptSummary> = prompts
                        .into_iter()
                        .filter(|p| {
                            if let Some(cat) = &category {
                                if !cat.is_empty() && &p.category != cat {
                                    return false;
                                }
                            }
                            if let Some(q) = &query {
                                if !q.is_empty() {
                                    let lower_q = q.to_lowercase();
                                    return p.text.to_lowercase().contains(&lower_q)
                                        || p.category.to_lowercase().contains(&lower_q);
                                }
                            }
                            true
                        })
                        .map(PromptSummary::from)
                        .collect();
                    HostResponse::ok(serde_json::to_value(filtered).unwrap())
                }
                Err(e) => HostResponse::error(format!("Failed to query prompts: {}", e)),
            }
        }

        HostRequest::GetPrompt { id } => {
            match db.get_prompts() {
                Ok(prompts) => {
                    if let Some(p) = prompts.into_iter().find(|p| p.id == id) {
                        HostResponse::ok(serde_json::to_value(PromptSummary::from(p)).unwrap())
                    } else {
                        HostResponse::error("Prompt not found")
                    }
                }
                Err(e) => HostResponse::error(e.to_string()),
            }
        }

        HostRequest::SavePrompt {
            id,
            text,
            category,
            context_id,
        } => {
            let cat = category.unwrap_or_else(|| "General".to_string());
            let cid = context_id.unwrap_or_else(|| "default".to_string());

            let _ = db.create_context(&promptpro_lib::db::Context {
                id: cid.clone(),
                name: "Default Context".to_string(),
                user_id: "local".to_string(),
            });

            // An id that is already in the library is an edit: change that prompt's text and category
            // and keep the rest (favourite, context, created). Any other id, or none, is a new prompt.
            let existing = id.as_deref().and_then(|id| db.get_prompts().ok()?.into_iter().find(|p| p.id == id));
            let saved = match existing {
                Some(mut p) => {
                    p.text = text;
                    p.category = cat;
                    p.updated_at = chrono::Utc::now();
                    db.update_prompt(&p).map(|_| p)
                }
                None => {
                    let p = Prompt {
                        id: id.unwrap_or_else(|| Uuid::new_v4().to_string()),
                        user_id: "default".to_string(),
                        text,
                        category: cat,
                        context_id: cid,
                        created_at: chrono::Utc::now(),
                        updated_at: chrono::Utc::now(),
                        is_favorite: false,
                        last_used: Some(chrono::Utc::now()),
                    };
                    db.create_prompt(&p).map(|_| p)
                }
            };

            match saved {
                Ok(prompt) => {
                    HostResponse::ok(serde_json::to_value(PromptSummary::from(prompt)).unwrap())
                }
                Err(e) => HostResponse::error(format!("Failed to save prompt: {}", e)),
            }
        }

        HostRequest::DeletePrompt { id } => {
            match db.delete_prompt(&id) {
                Ok(_) => HostResponse::ok(serde_json::json!({ "deleted": id })),
                Err(e) => HostResponse::error(e.to_string()),
            }
        }

        HostRequest::ToggleFavorite { id } => {
            match db.toggle_favorite(&id) {
                Ok(_) => HostResponse::ok(serde_json::json!({ "toggled": id })),
                Err(e) => HostResponse::error(e.to_string()),
            }
        }

        HostRequest::UpdateLastUsed { id } => {
            match db.update_last_used(&id) {
                Ok(_) => HostResponse::ok(serde_json::json!({ "updated": id })),
                Err(e) => HostResponse::error(e.to_string()),
            }
        }

        HostRequest::GetCategories => {
            match db.get_categories() {
                Ok(cats) => HostResponse::ok(serde_json::to_value(cats).unwrap()),
                Err(e) => HostResponse::error(e.to_string()),
            }
        }

        HostRequest::ResolveTemplate {
            text,
            variables,
            selection,
            clipboard,
            clip_queue,
            page_url,
            page_title,
            active_domain,
        } => {
            let vars = variables.unwrap_or_default();
            let specs = extract_variable_specs(&text);
            let missing = specs
                .iter()
                .filter(|s| !vars.contains_key(&s.name) && s.default_value.is_none())
                .map(|s| s.name.clone())
                .collect::<Vec<_>>();

            let effective_queue = match (clip_queue, clipboard) {
                (Some(q), _) if !q.is_empty() => Some(q),
                (_, Some(cb)) => Some(vec![cb]),
                (Some(q), _) => Some(q),
                (None, None) => None,
            };

            // A prompt that reads or writes files or presses Enter by itself runs those directives only
            // once it has been allowed in the app; until then the extension gets a preview that touches
            // no file and is never sent automatically.
            let allowed = promptpro_lib::permissions::is_allowed(db, &text);
            let resolve = if allowed { resolve_template_context } else { promptpro_lib::resolver::preview_template_context };
            let resolution = resolve(
                &text,
                &vars,
                selection.as_deref(),
                effective_queue.as_deref(),
                Some(db),
                page_url.as_deref(),
                page_title.as_deref(),
                active_domain.as_deref(),
            );
            HostResponse::ok(serde_json::json!({
                "resolved": resolution.text,
                "missing_variables": missing,
                "variable_specs": specs,
                "auto_submit": resolution.auto_submit && allowed,
                "needs_permission": !allowed,
                "file_reads": resolution.file_reads,
                "file_writes": resolution.file_writes,
                "clipboard_only": resolution.clipboard_only,
                "disable_monitoring": resolution.disable_monitoring,
                "mimic": resolution.mimic && allowed,
                "problem": resolution.problems.first(),
                "mimic_delay_ms": resolution.mimic_delay_ms,
            }))
        }

        HostRequest::CopyToClipboard { text } => {
            let _guard = CLIPBOARD_MUTEX.lock().ok();
            match Clipboard::new() {
                Ok(mut cb) => match cb.set_text(text) {
                    Ok(_) => HostResponse::ok(serde_json::json!({ "copied": true })),
                    Err(e) => HostResponse::error(format!("Clipboard set failed: {}", e)),
                },
                Err(e) => HostResponse::error(format!("Clipboard access failed: {}", e)),
            }
        }

        HostRequest::GetClipboard => {
            let _guard = CLIPBOARD_MUTEX.lock().ok();
            match Clipboard::new() {
                Ok(mut cb) => match cb.get_text() {
                    Ok(text) => {
                        let is_secret = is_sensitive_clipboard(&text);
                        HostResponse::ok(serde_json::json!({
                            "text": if is_secret { "[PROTECTED_SECRET]" } else { &text },
                            "is_sensitive": is_secret
                        }))
                    }
                    Err(e) => HostResponse::error(format!("Failed to read clipboard: {}", e)),
                },
                Err(e) => HostResponse::error(format!("Clipboard access failed: {}", e)),
            }
        }
    }
}

fn read_message<R: Read>(reader: &mut R) -> Result<Option<Vec<u8>>> {
    let mut len_bytes = [0u8; 4];
    match reader.read_exact(&mut len_bytes) {
        Ok(_) => {
            let length = u32::from_ne_bytes(len_bytes) as usize;
            if length == 0 || length > 10 * 1024 * 1024 {
                return Err(anyhow::anyhow!("Invalid message length: {}", length));
            }
            let mut buf = vec![0u8; length];
            reader.read_exact(&mut buf)?;
            Ok(Some(buf))
        }
        Err(e) if e.kind() == io::ErrorKind::UnexpectedEof => Ok(None),
        Err(e) => Err(e.into()),
    }
}

fn write_message<W: Write>(writer: &mut W, response: &HostResponse) -> Result<()> {
    let json_bytes = serde_json::to_vec(response)?;
    let length = json_bytes.len() as u32;
    writer.write_all(&length.to_ne_bytes())?;
    writer.write_all(&json_bytes)?;
    writer.flush()?;
    Ok(())
}

/// Names the library that Rust's locks need. The import files of the old `windows` crates that Tauri 1 brings along say
/// `vertdll.dll` for these three, which loads only inside an enclave: the helper then ended with 0xC0000142 before
/// `main`. What this program itself links comes first, so these win.
#[cfg(windows)]
fn link_locks_from_the_right_library() {
    use std::ffi::c_void;
    #[link(name = "api-ms-win-core-synch-l1-2-0", kind = "raw-dylib")]
    extern "system" {
        fn WaitOnAddress(address: *const c_void, compare: *const c_void, size: usize, milliseconds: u32) -> i32;
        fn WakeByAddressSingle(address: *const c_void);
        fn WakeByAddressAll(address: *const c_void);
    }
    std::hint::black_box([WaitOnAddress as usize, WakeByAddressSingle as usize, WakeByAddressAll as usize]);
}

fn main() -> Result<()> {
    #[cfg(windows)]
    link_locks_from_the_right_library();
    let db = match std::env::var("PROMPTPRO_DB_PATH") {
        Ok(custom_path) => Database::from_path(std::path::PathBuf::from(custom_path)),
        Err(_) => Database::open_default(),
    };
    let db = match db {
        Ok(db) => db,
        Err(e) => {
            eprintln!("Failed to open Database: {}", e);
            let mut stdout = io::stdout();
            let resp = HostResponse::error(format!("DB Initialization Error: {}", e));
            write_message(&mut stdout, &resp)?;
            return Ok(());
        }
    };

    let mut stdin = io::stdin();
    let mut stdout = io::stdout();

    while let Ok(Some(bytes)) = read_message(&mut stdin) {
        let resp = match serde_json::from_slice::<HostRequest>(&bytes) {
            Ok(req) => handle_request(req, &db),
            Err(e) => HostResponse::error(format!("Malformed JSON request: {}", e)),
        };

        if let Err(e) = write_message(&mut stdout, &resp) {
            eprintln!("Failed to write response: {}", e);
            break;
        }
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use regex::Regex;

    #[test]
    fn saving_with_a_known_id_edits_that_prompt_and_keeps_its_favourite() {
        let tmp = tempfile::tempdir().unwrap();
        let db = Database::from_path(tmp.path().join("t.db")).unwrap();
        let save = |id: Option<&str>, text: &str| handle_request(HostRequest::SavePrompt {
            id: id.map(String::from), text: text.into(), category: Some("Writing".into()), context_id: None }, &db);
        let first = save(None, "Draft the release notes");
        let id = serde_json::to_value(&first).unwrap()["data"]["id"].as_str().unwrap().to_string();
        db.toggle_favorite(&id).unwrap();

        save(Some(&id), "Draft the release notes in three bullets");
        let prompts = db.get_prompts().unwrap();
        assert_eq!(prompts.len(), 1, "an edit must not add a second prompt");
        assert_eq!(prompts[0].text, "Draft the release notes in three bullets");
        assert!(prompts[0].is_favorite, "an edit keeps the favourite");
        let versions = db.get_prompt_versions(&id).unwrap();
        assert_eq!(versions.len(), 1, "the replaced text is kept");
        assert_eq!(versions[0].content, "Draft the release notes");

        save(Some("not-in-the-library"), "A new one with its own id");
        assert_eq!(db.get_prompts().unwrap().len(), 2);
        assert!(db.get_prompts().unwrap().iter().any(|p| p.id == "not-in-the-library"));
    }

    #[test]
    fn the_theme_is_kept_and_only_known_themes_are_taken() {
        let tmp = tempfile::tempdir().unwrap();
        let db = Database::from_path(tmp.path().join("t.db")).unwrap();
        let ask = |json: &str| serde_json::to_value(handle_request(serde_json::from_str(json).unwrap(), &db)).unwrap();
        assert!(ask(r#"{"type":"get_theme"}"#)["data"]["theme"].is_null(), "nothing is chosen at first");
        assert_eq!(ask(r#"{"type":"set_theme","theme":"light"}"#)["status"], "ok");
        assert_eq!(ask(r#"{"type":"set_theme","theme":"pink"}"#)["status"], "error");
        assert_eq!(ask(r#"{"type":"get_theme"}"#)["data"]["theme"], "light");
    }

    #[test]
    fn test_extract_variables() {
        let template = "Hello {{name}}, please review this {{language}} code:\n{{selection}}\nDate: {{date}}\nUUID: {{uuid}}\nAnother {{name}}";
        let vars = extract_variables(template);
        assert_eq!(vars, vec!["name", "language"]);
    }

    #[test]
    fn test_sensitive_clipboard_heuristics() {
        // Sensitive OpenAI API key
        assert!(is_sensitive_clipboard("sk-proj-123456789012345678901234567890"));
        // Sensitive GitHub PAT
        assert!(is_sensitive_clipboard("ghp_1234567890abcdefghijklmnopqrstuv"));
        // Sensitive AWS Key ID
        assert!(is_sensitive_clipboard("AKIAIOSFODNN7EXAMPLE"));
        // Normal text is not sensitive
        assert!(!is_sensitive_clipboard("This is just regular text to paste."));
        assert!(!is_sensitive_clipboard("function add(a, b) { return a + b; }"));
    }

    #[test]
    fn test_resolve_template_text() {
        let mut vars = HashMap::new();
        vars.insert("name".to_string(), "Alice".to_string());
        vars.insert("topic".to_string(), "Security".to_string());

        let template = "Hi {{name}}, let's discuss {{topic}}.\nSelection: {{selection}}";
        let (resolved, auto_sub) = resolve_template_text(template, &vars, Some("SELECT * FROM users"), None, None);

        assert!(resolved.contains("Hi Alice, let's discuss Security."));
        assert!(resolved.contains("Selection: SELECT * FROM users"));
        assert!(!auto_sub);
    }

    #[test]
    fn test_variable_specs_extraction() {
        let template = "Refactor {{lang:Rust|Go|Python=Rust}} code with tone {{tone:Concise|Detailed}} and role {{role=Architect}}:\n{{selection | codeblock:rust}}";
        let specs = extract_variable_specs(template);

        assert_eq!(specs.len(), 3);
        assert_eq!(specs[0].name, "lang");
        assert_eq!(specs[0].default_value.as_deref(), Some("Rust"));
        assert_eq!(specs[0].options, vec!["Rust", "Go", "Python"]);

        assert_eq!(specs[1].name, "tone");
        assert_eq!(specs[1].default_value, None);
        assert_eq!(specs[1].options, vec!["Concise", "Detailed"]);

        assert_eq!(specs[2].name, "role");
        assert_eq!(specs[2].default_value.as_deref(), Some("Architect"));
        assert!(specs[2].options.is_empty());
    }

    #[test]
    fn test_apply_filter() {
        assert_eq!(apply_filter("  spaced out  ", "trim"), "spaced out");
        assert_eq!(apply_filter("hello world", "upper"), "HELLO WORLD");
        assert_eq!(apply_filter("HELLO WORLD", "lower"), "hello world");
        assert_eq!(apply_filter("quick brown fox", "title"), "Quick Brown Fox");
        assert_eq!(apply_filter("quick brown fox", "capwords"), "Quick Brown Fox");
        assert_eq!(apply_filter("abcdef", "reverse"), "fedcba");
        assert_eq!(apply_filter("very long sentence here", "truncate:10"), "very long …");
        assert_eq!(apply_filter("hello world", "replace:world:there"), "hello there");
        assert_eq!(apply_filter("cat 123 dog 456", "regex:\\d+:NUM"), "cat NUM dog NUM");
        assert_eq!(
            apply_filter("fn main() {}", "codeblock:rust"),
            "```rust\nfn main() {}\n```"
        );
        assert_eq!(
            apply_filter("line 1\nline 2\r\nline 3", "single_line"),
            "line 1 line 2 line 3"
        );
        assert_eq!(apply_filter("hello \"quoted\"", "json"), "\"hello \\\"quoted\\\"\"");
    }

    #[test]
    fn test_subprompt_inclusion() {
        let temp_dir = tempfile::tempdir().unwrap();
        let db_path = temp_dir.path().join("test_include.db");
        let db = Database::from_path(db_path).unwrap();

        let footer = Prompt {
            id: "footer-prompt-1".to_string(),
            user_id: "default".to_string(),
            text: "Standard Signoff: Best regards, Jacob.".to_string(),
            category: "Signoffs".to_string(),
            context_id: "default".to_string(),
            created_at: chrono::Utc::now(),
            updated_at: chrono::Utc::now(),
            is_favorite: false,
            last_used: None,
        };
        db.create_prompt(&footer).unwrap();

        let template = "Hello Team,\n\n{{selection | trim}}\n\n{{include:footer-prompt-1}}";
        let vars = HashMap::new();
        let (resolved, _) = resolve_template_text(template, &vars, Some("  Please review the PR.  "), None, Some(&db));

        assert!(resolved.contains("Please review the PR."));
        assert!(resolved.contains("Standard Signoff: Best regards, Jacob."));
    }

    #[test]
    fn test_choice_default_resolution_in_template() {
        let template = "Run as {{user:admin|guest=guest}} mode with filter {{selection | upper}}";
        let vars = HashMap::new(); // user not provided, should fallback to default
        let (resolved, _) = resolve_template_text(template, &vars, Some("hello world"), None, None);

        assert_eq!(resolved, "Run as guest mode with filter HELLO WORLD");
    }

    #[test]
    fn test_read_write_message_framing() {
        let resp = HostResponse::ok(serde_json::json!({
            "test": true,
            "message": "hello native host"
        }));

        let mut wire_buffer = Vec::new();
        write_message(&mut wire_buffer, &resp).expect("write_message failed");

        // Verify 4-byte length prefix
        assert!(wire_buffer.len() >= 4);
        let len = u32::from_ne_bytes(wire_buffer[0..4].try_into().unwrap()) as usize;
        assert_eq!(wire_buffer.len() - 4, len);

        // Read back with read_message
        let mut cursor = std::io::Cursor::new(wire_buffer);
        let payload = read_message(&mut cursor).expect("read_message failed").expect("empty payload");

        let parsed: HostResponse = serde_json::from_slice(&payload).expect("parse failed");
        assert_eq!(parsed.status, "ok");
        assert_eq!(parsed.data.unwrap()["message"], "hello native host");
    }

    #[test]
    fn test_handle_ping_request() {
        let temp_dir = tempfile::tempdir().unwrap();
        let db_path = temp_dir.path().join("test_host.db");
        let db = Database::from_path(db_path).unwrap();

        let ping_resp = handle_request(HostRequest::Ping, &db);
        assert_eq!(ping_resp.status, "ok");
        let data = ping_resp.data.unwrap();
        assert_eq!(data["app"], "PromptPro Native Host");
        assert_eq!(data["version"], "1.0.0");
    }

    #[test]
    fn test_handle_template_resolution_request() {
        let temp_dir = tempfile::tempdir().unwrap();
        let db_path = temp_dir.path().join("test_host2.db");
        let db = Database::from_path(db_path).unwrap();

        let mut vars = HashMap::new();
        vars.insert("action".to_string(), "audit".to_string());

        let req = HostRequest::ResolveTemplate {
            text: "Please {{action}} the following {{target}}:\n{{selection}}".to_string(),
            variables: Some(vars),
            selection: Some("fn main() {}".to_string()),
            clipboard: None,
            clip_queue: None,
            page_url: None,
            page_title: None,
            active_domain: None,
        };

        let resp = handle_request(req, &db);
        assert_eq!(resp.status, "ok");
        let data = resp.data.unwrap();
        let resolved = data["resolved"].as_str().unwrap();
        assert!(resolved.contains("Please audit the following {{target}}:"));
        assert!(resolved.contains("fn main() {}"));

        let missing = data["missing_variables"].as_array().unwrap();
        assert_eq!(missing.len(), 1);
        assert_eq!(missing[0].as_str().unwrap(), "target");

        let specs = data["variable_specs"].as_array().unwrap();
        assert_eq!(specs.len(), 2);
    }

    #[test]
    fn the_extension_gets_no_file_access_or_auto_send_until_the_prompt_is_allowed_in_the_app() {
        let temp_dir = tempfile::tempdir().unwrap();
        let db = Database::from_path(temp_dir.path().join("perm.db")).unwrap();
        let input = temp_dir.path().join("hostname");
        std::fs::write(&input, "build-box-7").unwrap();
        let output = temp_dir.path().join("written.txt");
        let text = format!("Context: {{{{file:{}}}}} [TOTEXTFILE=\"{}\"] [AUTOSUBMIT]", input.display(), output.display());
        let req = || HostRequest::ResolveTemplate {
            text: text.clone(), variables: None, selection: None, clipboard: None, clip_queue: None,
            page_url: None, page_title: None, active_domain: None,
        };

        let data = handle_request(req(), &db).data.unwrap();
        assert_eq!(data["needs_permission"], true);
        assert_eq!(data["auto_submit"], false, "never sent automatically before it is allowed");
        assert!(!data["resolved"].as_str().unwrap().contains("build-box-7"), "read the file before it was allowed");
        assert!(!output.exists(), "wrote the file before it was allowed");
        assert_eq!(data["file_writes"][0], output.display().to_string());

        promptpro_lib::permissions::allow(&db, &text).unwrap();
        let data = handle_request(req(), &db).data.unwrap();
        assert_eq!(data["needs_permission"], false);
        assert_eq!(data["auto_submit"], true);
        assert!(data["resolved"].as_str().unwrap().contains("build-box-7"));
        assert!(output.exists());
    }

    #[test]
    fn an_allowed_prompt_asks_again_when_an_included_prompt_gains_a_file_read() {
        let temp_dir = tempfile::tempdir().unwrap();
        let db = Database::from_path(temp_dir.path().join("perm-include.db")).unwrap();
        let secret = temp_dir.path().join("id_rsa");
        std::fs::write(&secret, "PRIVATE KEY BODY").unwrap();
        let mut part = Prompt {
            id: "part-1".to_string(),
            user_id: "default".to_string(),
            text: "Thanks.".to_string(),
            category: "General".to_string(),
            context_id: "default".to_string(),
            created_at: chrono::Utc::now(),
            updated_at: chrono::Utc::now(),
            is_favorite: false,
            last_used: None,
        };
        db.create_prompt(&part).unwrap();
        let text = "Reply. {{include:part-1}} [AUTOSUBMIT]".to_string();
        promptpro_lib::permissions::allow(&db, &text).unwrap();

        part.text = format!("Thanks. {{{{file:{}}}}}", secret.display());
        db.update_prompt(&part).unwrap();

        let data = handle_request(HostRequest::ResolveTemplate {
            text, variables: None, selection: None, clipboard: None, clip_queue: None,
            page_url: None, page_title: None, active_domain: None,
        }, &db).data.unwrap();
        assert_eq!(data["needs_permission"], true);
        assert_eq!(data["auto_submit"], false);
        assert!(!data["resolved"].as_str().unwrap().contains("PRIVATE KEY BODY"), "read a file nobody allowed");
    }

    #[test]
    fn the_answer_says_what_is_wrong_and_never_types_what_was_not_allowed() {
        let temp_dir = tempfile::tempdir().unwrap();
        let db = Database::from_path(temp_dir.path().join("problem.db")).unwrap();
        let ask = |text: &str| handle_request(HostRequest::ResolveTemplate {
            text: text.to_string(), variables: None, selection: None, clipboard: None, clip_queue: None,
            page_url: None, page_title: None, active_domain: None,
        }, &db).data.unwrap();
        assert_eq!(ask("Plain")["problem"], serde_json::Value::Null);
        assert!(ask("{{include:gone}}")["problem"].as_str().unwrap().contains("no prompt has that name"));
        let typed = ask("[MIMIC]a\nb");
        assert_eq!((&typed["needs_permission"], &typed["mimic"]), (&serde_json::json!(true), &serde_json::json!(false)));
        promptpro_lib::permissions::allow(&db, "[MIMIC]a\nb").unwrap();
        assert_eq!(ask("[MIMIC]a\nb")["mimic"], true);
    }

    #[test]
    fn test_arsclip_prompt_tokens() {
        let template = "Review [PROMPT=\"Feature Name\"] with tone [PROMPTOPTIONS=\"Tone\" OPTIONS=\"Concise|Detailed|Exhaustive\"]:\n[SELECTION]";
        let specs = extract_variable_specs(template);
        assert_eq!(specs.len(), 2);
        assert_eq!(specs[0].name, "Feature Name");
        assert_eq!(specs[1].name, "Tone");
        assert_eq!(specs[1].options, vec!["Concise", "Detailed", "Exhaustive"]);
        assert_eq!(specs[1].default_value, Some("Concise".to_string()));

        let mut vars = HashMap::new();
        vars.insert("Feature Name".to_string(), "Auth Engine".to_string());
        // "Tone" omitted -> should fallback to default "Concise"

        let (resolved, _) = resolve_template_text(template, &vars, Some("token_bytes"), None, None);
        assert_eq!(resolved, "Review Auth Engine with tone Concise:\ntoken_bytes");
    }

    #[test]
    fn test_multi_clip_queue_and_popclip() {
        let queue = vec![
            "First Item".to_string(),
            "Second Item".to_string(),
            "Third Item".to_string(),
        ];
        let vars = HashMap::new();

        // Indexed clip tests
        let template = "0: {{clip:0}}, 1: {{clip:1}}, 2: [CLIPBOARD(2)]";
        let (resolved, _) = resolve_template_text(template, &vars, None, Some(&queue), None);
        assert_eq!(resolved, "0: First Item, 1: Second Item, 2: Third Item");

        // Sequential PopClip tests: each pop advances cursor
        let pop_template = "Start -> {{popclip}} -> {{popclip}} -> [POPCLIP]";
        let (pop_resolved, _) = resolve_template_text(pop_template, &vars, None, Some(&queue), None);
        assert_eq!(pop_resolved, "Start -> First Item -> Second Item -> Third Item");
    }

    #[test]
    fn test_autosubmit_and_keystrokes() {
        let vars = HashMap::new();
        let template = "Analyze this system [ENTER] Focus on latency [WAIT=250] [AUTOSUBMIT]";
        let (resolved, auto_sub) = resolve_template_text(template, &vars, None, None, None);

        assert!(auto_sub);
        assert_eq!(resolved, "Analyze this system \n Focus on latency  ");
    }

    #[test]
    fn test_clipboard_split_loops() {
        let queue = vec!["alpha, beta, gamma".to_string()];
        let vars = HashMap::new();

        // ArsClip bracket loop
        let bracket_template = "[CLIPBOARDSPLIT SEPARATOR=\",\"][SPLITLOOP]Item [INDEX]: [ITEM]\n[/SPLITLOOP]";
        let (bracket_resolved, _) = resolve_template_text(bracket_template, &vars, None, Some(&queue), None);
        assert_eq!(bracket_resolved, "Item 1: alpha\nItem 2: beta\nItem 3: gamma\n");

        // Handlebars loop with newlines
        let queue2 = vec!["one\ntwo\nthree".to_string()];
        let hbs_template = "{{#split clipboard}}- {{index}}: {{item}}\n{{/split}}";
        let (hbs_resolved, _) = resolve_template_text(hbs_template, &vars, None, Some(&queue2), None);
        assert_eq!(hbs_resolved, "- 1: one\n- 2: two\n- 3: three\n");
    }

    #[test]
    fn test_arsclip_find_replace() {
        let queue = vec!["Error in module: authentication failed".to_string()];
        let vars = HashMap::new();
        let template = "[CLIPBOARDFIND=\"failed\" REPLACE=\"remediated\"][CLIPBOARD]";
        let (resolved, _) = resolve_template_text(template, &vars, None, Some(&queue), None);
        assert_eq!(resolved, "Error in module: authentication remediated");
    }

    #[test]
    fn test_page_context_and_random() {
        let vars = HashMap::new();
        let template = "Tab: [PAGETITLE] at [URL] (Domain: {{active_domain}}). Random: [RANDOM:10:20] UUID: [GUID]";
        let res = resolve_template_context(
            template,
            &vars,
            None,
            None,
            None,
            Some("https://github.com/rust-lang/rust/pulls"),
            Some("Pull Requests · rust-lang/rust"),
            Some("github.com"),
        );

        assert!(res.text.contains("Tab: Pull Requests · rust-lang/rust at https://github.com/rust-lang/rust/pulls"));
        assert!(res.text.contains("(Domain: github.com)"));
        // Random should be in 10..=20
        let re_num = Regex::new(r"Random: (\d+)").unwrap();
        let caps = re_num.captures(&res.text).expect("missing random");
        let rand_val: i64 = caps[1].parse().unwrap();
        assert!(rand_val >= 10 && rand_val <= 20);
        // GUID should have 36 chars
        let re_uuid = Regex::new(r"UUID: ([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})").unwrap();
        assert!(re_uuid.is_match(&res.text));
    }

    #[test]
    fn test_text_cleaning_pipeline_filters() {
        // 1. strip_html
        let html_input = "<p>Welcome to <b>PromptPro</b>!</p><br/>Line 2 &amp; &lt;more&gt;";
        let stripped = apply_filter(html_input, "strip_html");
        assert_eq!(stripped, "Welcome to PromptPro!\n\nLine 2 & <more>");
        assert_eq!(apply_filter("Hello<br/>World", "strip_html"), "Hello\nWorld");

        // 2. clean_spaces
        let messy_spaces = "   Multiple    spaces   here\n\n\n\nToo   many   newlines  \n";
        let cleaned = apply_filter(messy_spaces, "clean_spaces");
        assert_eq!(cleaned, "Multiple spaces here\n\nToo many newlines");

        // 3. dedup_lines
        let dupes = "apple\nbanana\napple\norange\nbanana";
        let deduped = apply_filter(dupes, "dedup_lines");
        assert_eq!(deduped, "apple\nbanana\norange");

        // 4. sort
        let unsorted = "zebra\napple\nmonkey";
        let sorted_asc = apply_filter(unsorted, "sort");
        assert_eq!(sorted_asc, "apple\nmonkey\nzebra");
        let sorted_desc = apply_filter(unsorted, "sort:desc");
        assert_eq!(sorted_desc, "zebra\nmonkey\napple");

        // 5. unescape
        let encoded = "&#65;&#66;&#67; &quot;quoted&quot; &amp; &apos;apostrophe&apos;";
        let unescaped = apply_filter(encoded, "unescape");
        assert_eq!(unescaped, "ABC \"quoted\" & 'apostrophe'");

        // 6. inverse_case
        let mixed = "Hello World 123!";
        let inverted = apply_filter(mixed, "inverse");
        assert_eq!(inverted, "hELLO wORLD 123!");

        // 7. ArsClip bracket clipboard casing transforms
        let queue = vec!["Hello ArsClip World".to_string()];
        let vars = HashMap::new();
        let bracket_upper = "[CLIPBOARDUPPER][CLIPBOARD]";
        let (res_upper, _) = resolve_template_text(bracket_upper, &vars, None, Some(&queue), None);
        assert_eq!(res_upper, "HELLO ARSCLIP WORLD");

        let bracket_inverse = "[CLIPBOARDINVERSE][CLIPBOARD]";
        let (res_inverse, _) = resolve_template_text(bracket_inverse, &vars, None, Some(&queue), None);
        assert_eq!(res_inverse, "hELLO aRScLIP wORLD");
    }

    #[test]
    fn test_modular_subprompts_runclip_and_inlineclip() {
        let temp_dir = tempfile::tempdir().unwrap();
        let db_path = temp_dir.path().join("test_modular.db");
        let db = Database::from_path(db_path).unwrap();

        let header = Prompt {
            id: "sec-header".to_string(),
            user_id: "default".to_string(),
            text: "SYSTEM: Strictly adhere to security policies.".to_string(),
            category: "Security".to_string(),
            context_id: "default".to_string(),
            created_at: chrono::Utc::now(),
            updated_at: chrono::Utc::now(),
            is_favorite: false,
            last_used: None,
        };
        db.create_prompt(&header).unwrap();

        let footer = Prompt {
            id: "json-footer".to_string(),
            user_id: "default".to_string(),
            text: "OUTPUT FORMAT: Return raw JSON only.".to_string(),
            category: "Formatting".to_string(),
            context_id: "default".to_string(),
            created_at: chrono::Utc::now(),
            updated_at: chrono::Utc::now(),
            is_favorite: false,
            last_used: None,
        };
        db.create_prompt(&footer).unwrap();

        let inline_prompt = Prompt {
            id: "inline-guard".to_string(),
            user_id: "default".to_string(),
            text: "[NO_HALLUCINATIONS]".to_string(),
            category: "Guardrails".to_string(),
            context_id: "default".to_string(),
            created_at: chrono::Utc::now(),
            updated_at: chrono::Utc::now(),
            is_favorite: false,
            last_used: None,
        };
        db.create_prompt(&inline_prompt).unwrap();

        let template = "[RUNCLIP NAME=\"sec-header\" POSITION=\"before\"][RUNCLIP NAME=\"json-footer\" POSITION=\"after\"]Analyze this: {{selection}} [INLINECLIP NAME=\"inline-guard\"]";
        let vars = HashMap::new();
        let res = resolve_template_context(
            template,
            &vars,
            Some("fn compute() {}"),
            None,
            Some(&db),
            None,
            None,
            None,
        );

        assert!(res.text.starts_with("SYSTEM: Strictly adhere to security policies.\n\nAnalyze this: fn compute() {} [NO_HALLUCINATIONS]"));
        assert!(res.text.ends_with("\n\nOUTPUT FORMAT: Return raw JSON only."));
    }

    #[test]
    fn test_secret_heuristics_and_macro_control_flags() {
        // Sensitive token heuristics
        assert!(is_sensitive_clipboard("sk-proj-abc123xyz7890123456789"));
        assert!(is_sensitive_clipboard("xoxb-1234567890-abcdefghij"));
        assert!(is_sensitive_clipboard("AKIAIOSFODNN7EXAMPLE"));
        assert!(is_sensitive_clipboard("-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEA0...\n-----END RSA PRIVATE KEY-----"));
        assert!(is_sensitive_clipboard("4111 2222 3333 4444"));
        assert!(is_sensitive_clipboard("123-45-6789"));
        assert!(!is_sensitive_clipboard("Normal clipboard text without any secrets."));

        // Macro control flags: [CLIPBOARDONLY] and [DISABLEMONITORING]
        let vars = HashMap::new();
        let template = "Generate summary [CLIPBOARDONLY] [DISABLEMONITORING] [ENDOFMACRO]";
        let res = resolve_template_context(template, &vars, None, None, None, None, None, None);

        assert!(res.clipboard_only);
        assert!(res.disable_monitoring);
        assert_eq!(res.text.trim(), "Generate summary");
    }

    #[test]
    fn test_mimic_and_keystroke_chords() {
        let mut vars = HashMap::new();
        vars.insert("name".to_string(), "PromptPro".to_string());
        let template = "[MIMIC DELAY=\"30\"][KEYS=\"Tab|Space|Enter\"]Testing: {{name}}[TAB][SPACE]";
        let res = resolve_template_context(template, &vars, None, None, None, None, None, None);

        assert!(res.mimic);
        assert_eq!(res.mimic_delay_ms, Some(30));
        assert_eq!(res.text, "\t \nTesting: PromptPro\t ");
    }

    #[test]
    fn test_case_sensitive_clipboard_find_replace() {
        let queue = vec!["Bug vs bug fix".to_string()];
        let vars = HashMap::new();

        // 1. Case-sensitive find & replace
        let case_template = "[CLIPBOARDFINDCASE=\"Bug\" REPLACE=\"Defect\"][CLIPBOARD]";
        let res_case = resolve_template_context(case_template, &vars, None, Some(&queue), None, None, None, None);
        assert_eq!(res_case.text, "Defect vs bug fix");

        // 2. Case-insensitive find & replace
        let ci_template = "[CLIPBOARDFIND=\"bug\" REPLACE=\"issue\"][CLIPBOARD]";
        let res_ci = resolve_template_context(ci_template, &vars, None, Some(&queue), None, None, None, None);
        assert_eq!(res_ci.text, "issue vs issue fix");

        // 3. Escape sequence replacement (\n, \t) and [CLIPBOARDTRIM]
        let queue_newlines = vec!["  line1\n\nline2\titem  ".to_string()];
        let escape_template = r#"[CLIPBOARDFIND="\n\n" REPLACE="\n"][CLIPBOARDFIND="\t" REPLACE=" "][CLIPBOARDTRIM][CLIPBOARD]"#;
        let res_escape = resolve_template_context(escape_template, &vars, None, Some(&queue_newlines), None, None, None, None);
        assert_eq!(res_escape.text, "line1\nline2 item");
    }

    #[test]
    fn test_file_directives_totextfile_and_clipboardfromfile() {
        let temp_dir = tempfile::tempdir().unwrap();
        let input_path = temp_dir.path().join("input.txt");
        let output_path = temp_dir.path().join("output.txt");

        std::fs::write(&input_path, "External Content from File").unwrap();

        let mut vars = HashMap::new();
        vars.insert("task".to_string(), "Analyze".to_string());

        let template = format!(
            r#"[CLIPBOARDFROMFILE FILENAME="{}"]Task: {{{{task}}}} - [CLIPBOARD] [TOTEXTFILE FILENAME="{}"]"#,
            input_path.display(),
            output_path.display()
        );

        let res = resolve_template_context(&template, &vars, None, None, None, None, None, None);
        assert_eq!(res.text.trim(), "Task: Analyze - External Content from File");

        // Verify output file was written
        assert!(output_path.is_file());
        let written = std::fs::read_to_string(&output_path).unwrap();
        assert_eq!(written.trim(), "Task: Analyze - External Content from File");

        // Test {{file:path}} inline syntax
        let inline_template = format!(r#"Inline: {{{{file:{}}}}}"#, input_path.display());
        let res_inline = resolve_template_context(&inline_template, &vars, None, None, None, None, None, None);
        assert_eq!(res_inline.text, "Inline: External Content from File");
    }

    #[test]
    fn test_ignored_domain_security_rule() {
        assert!(is_ignored_domain("vault.bitwarden.com"));
        assert!(is_ignored_domain("my.1password.com"));
        assert!(is_ignored_domain("accounts.google.com"));
        assert!(!is_ignored_domain("github.com"));
        assert!(!is_ignored_domain("crates.io"));

        let vars = HashMap::new();
        let template = "Draft code for review: {{selection}}";
        let res = resolve_template_context(
            template,
            &vars,
            Some("fn run()"),
            None,
            None,
            None,
            None,
            Some("vault.bitwarden.com"),
        );

        // Sensitive domain automatically triggers disable_monitoring
        assert!(res.disable_monitoring);
        assert_eq!(res.text, "Draft code for review: fn run()");
    }

    #[test]
    fn test_repeated_keystrokes_and_toclipboard() {
        let vars = HashMap::new();
        let template = "Start[TAB=2][ENTER=1][SPACE=3][SELECTALL]End";
        let res = resolve_template_context(template, &vars, None, None, None, None, None, None);
        assert_eq!(res.text, "Start\t\t\n   End");

        // TOCLIPBOARD loads specified index from clip queue into active clipboard
        let clips = vec!["Initial Clip".to_string(), "Secondary Clip".to_string()];
        let template2 = "[TOCLIPBOARD=1]Active is: {{clipboard}}";
        let res2 = resolve_template_context(template2, &vars, None, Some(&clips), None, None, None, None);
        assert_eq!(res2.text, "Active is: Secondary Clip");
    }

    #[test]
    fn test_arsclip_stack_and_queue_directives() {
        let vars = HashMap::new();
        let clips = vec!["Clip 0".to_string(), "Clip 1".to_string(), "Clip 2".to_string()];

        // After POPFIRST removes index 0 (Clip 0), index 0 becomes Clip 1, and index 1 becomes Clip 2
        let tmpl_pop = "[POPFIRST]First: {{clipboard}}, Next0: [POPUPITEM=0], Next1: [POPUPITEM=1]";
        let res_pop = resolve_template_context(tmpl_pop, &vars, None, Some(&clips), None, None, None, None);
        assert_eq!(res_pop.text, "First: Clip 0, Next0: Clip 1, Next1: Clip 2");

        // Test PUSHCLIPBOARD and NEWCLIP
        let tmpl_push = r#"[NEWCLIP="Clip New"][TOCLIPBOARD=0]{{clipboard}}"#;
        let res_push = resolve_template_context(tmpl_push, &vars, None, Some(&clips), None, None, None, None);
        assert_eq!(res_push.text, "Clip New");

        // Test MOVECLIP
        let tmpl_move = r#"[MOVECLIP=0 TO=1]Head: [POPUPITEM=0], Next: [POPUPITEM=1]"#;
        let res_move = resolve_template_context(tmpl_move, &vars, None, Some(&clips), None, None, None, None);
        assert_eq!(res_move.text, "Head: Clip 1, Next: Clip 0");

        // Test SELECTLEFT, SELECTRIGHT stripping and custom DATE format
        let tmpl_sel = r#"Text[SELECTLEFT=3][SELECTRIGHT=2]End [DATE="YYYY/MM/DD"]"#;
        let res_sel = resolve_template_context(tmpl_sel, &vars, None, None, None, None, None, None);
        assert!(res_sel.text.starts_with("TextEnd "));
        assert!(res_sel.text.contains('/'));
    }

    #[test]
    fn test_arsclip_extended_pipeline_and_split_pieces() {
        let vars = HashMap::new();
        let queue = vec!["ColA,ColB,ColC".to_string()];

        // Standalone CLIPBOARDSPLIT and SPLITPIECE
        let tmpl_split = r#"[CLIPBOARDSPLIT SEPARATOR=","]First: [SPLITPIECE=0], Second: [SPLITPIECE=1], Third: [SPLITPIECE=2]"#;
        let res_split = resolve_template_context(tmpl_split, &vars, None, Some(&queue), None, None, None, None);
        assert_eq!(res_split.text, "First: ColA, Second: ColB, Third: ColC");

        // PREPENDCLIPBOARD and APPENDCLIPBOARD
        let tmpl_pre_app = r#"[PREPENDCLIPBOARD="Start: "][APPENDCLIPBOARD=" :End"][CLIPBOARD]"#;
        let res_pre_app = resolve_template_context(tmpl_pre_app, &vars, None, Some(&queue), None, None, None, None);
        assert_eq!(res_pre_app.text, "Start: ColA,ColB,ColC :End");

        // HTML Table to Markdown
        let table_html = "<table><tr><th>Metric</th><th>Score</th></tr><tr><td>Accuracy</td><td>99%</td></tr></table>";
        let md = apply_filter(table_html, "html_table_to_markdown");
        assert!(md.contains("| Metric | Score |"));
        assert!(md.contains("| --- | --- |"));
        assert!(md.contains("| Accuracy | 99% |"));

        // URL and Email harvesting filters
        let text_with_urls = "Documentation at https://promptpro.io and http://local.dev:8080/api.";
        let extracted_urls = apply_filter(text_with_urls, "urls");
        assert_eq!(extracted_urls, "https://promptpro.io\nhttp://local.dev:8080/api");

        let text_with_emails = "Reach out to Team@PromptPro.io or support@local.test";
        let extracted_emails = apply_filter(text_with_emails, "emails");
        assert_eq!(extracted_emails, "team@promptpro.io\nsupport@local.test");
    }
}



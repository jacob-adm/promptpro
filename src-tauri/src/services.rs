//! "PromptPro: Save Selection as Prompt" in the macOS Services menu, so Terminal, iTerm2 and any
//! other app with a Services menu can save selected text the way the browser extension's
//! right-click item does: trimmed, under Saved, and refused when it looks like a secret.
//! `src-tauri/Info.plist` declares the Service; `install` registers the object that answers it.

use chrono::Utc;
use promptpro_lib::db::{Database, Prompt};
use promptpro_lib::resolver::is_sensitive_clipboard;
use uuid::Uuid;

#[derive(Debug, PartialEq, Eq)]
pub enum Outcome {
    /// Saved as a new prompt with this id.
    Saved(String),
    Empty,
    Secret,
}

/// Saves a selection with the extension's rules (`onContextMenuClicked` in background.js).
pub fn save_selection(db: &Database, text: &str) -> Result<Outcome, String> {
    let text = text.trim();
    if text.is_empty() {
        return Ok(Outcome::Empty);
    }
    if is_sensitive_clipboard(text) {
        return Ok(Outcome::Secret);
    }
    let now = Utc::now();
    let prompt = Prompt {
        id: Uuid::new_v4().to_string(),
        user_id: "default".to_string(),
        text: text.to_string(),
        category: "Saved".to_string(),
        context_id: "default".to_string(),
        created_at: now,
        updated_at: now,
        is_favorite: false,
        last_used: None,
    };
    db.create_prompt(&prompt).map_err(|e| e.to_string())?;
    Ok(Outcome::Saved(prompt.id))
}

/// What the notification says after a save.
pub fn message(result: &Result<Outcome, String>) -> String {
    match result {
        Ok(Outcome::Saved(_)) => "Saved selection to PromptPro.".into(),
        Ok(Outcome::Empty) => "Selection not saved: it is empty.".into(),
        Ok(Outcome::Secret) => "Selection not saved: it looks like it contains a secret, such as a key or password.".into(),
        Err(e) => format!("Selection not saved: {e}"),
    }
}

#[cfg(target_os = "macos")]
pub fn install(app: &tauri::AppHandle) -> Result<(), String> {
    macos::install(app.clone())
}

#[cfg(not(target_os = "macos"))]
pub fn install(_app: &tauri::AppHandle) -> Result<(), String> {
    Ok(())
}

#[cfg(target_os = "macos")]
#[allow(unexpected_cfgs)] // objc 0.2 macros test a `cargo-clippy` cfg that newer rustc flags
mod macos {
    use super::*;
    use cocoa::base::{id, nil};
    use cocoa::foundation::NSString;
    use objc::declare::ClassDecl;
    use objc::runtime::{Object, Sel};
    use objc::{class, msg_send, sel, sel_impl};
    use std::ffi::{c_void, CStr};
    use std::sync::OnceLock;
    use tauri::{AppHandle, Manager};

    static APP: OnceLock<AppHandle> = OnceLock::new();

    #[link(name = "AppKit", kind = "framework")]
    extern "C" {
        static NSPasteboardTypeString: id;
        fn NSUpdateDynamicServices();
    }

    /// `saveSelection:userData:error:`, the NSMessage in Info.plist. AppKit calls it on the main thread.
    extern "C" fn save_selection_service(_this: &Object, _cmd: Sel, pboard: id, _user_data: id, _error: *mut c_void) {
        let Some(app) = APP.get() else { return };
        let text = unsafe {
            let s: id = msg_send![pboard, stringForType: NSPasteboardTypeString];
            if s == nil { String::new() } else { CStr::from_ptr(s.UTF8String()).to_string_lossy().into_owned() }
        };
        let result = Database::new(app).map_err(|e| e.to_string()).and_then(|db| save_selection(&db, &text));
        if matches!(result, Ok(Outcome::Saved(_))) {
            let _ = app.emit_all("prompts://changed", ());
        }
        if let Err(e) = &result {
            eprintln!("[services] {e}");
        }
        let _ = tauri::api::notification::Notification::new(&app.config().tauri.bundle.identifier)
            .title("PromptPro")
            .body(message(&result))
            .show();
    }

    pub fn install(app: AppHandle) -> Result<(), String> {
        APP.set(app).map_err(|_| "Services provider already installed".to_string())?;
        unsafe {
            let mut decl = ClassDecl::new("PromptProServices", class!(NSObject)).ok_or("Services class exists")?;
            decl.add_method(
                sel!(saveSelection:userData:error:),
                save_selection_service as extern "C" fn(&Object, Sel, id, id, *mut c_void),
            );
            let provider: id = msg_send![decl.register(), new]; // kept for the app's life
            let ns_app: id = msg_send![class!(NSApplication), sharedApplication];
            let _: () = msg_send![ns_app, setServicesProvider: provider];
            NSUpdateDynamicServices();
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn library() -> (tempfile::TempDir, Database) {
        let dir = tempfile::tempdir().unwrap();
        let db = Database::from_path(dir.path().join("t.db")).unwrap();
        (dir, db)
    }

    #[test]
    fn a_selection_is_saved_trimmed_under_saved() {
        let (_dir, db) = library();
        let Ok(Outcome::Saved(id)) = save_selection(&db, "  Summarize this log\n") else { panic!("not saved") };
        let prompts = db.get_prompts().unwrap();
        assert_eq!(prompts.len(), 1);
        assert_eq!((prompts[0].id.as_str(), prompts[0].text.as_str(), prompts[0].category.as_str()), (id.as_str(), "Summarize this log", "Saved"));
    }

    #[test]
    fn a_selection_that_looks_like_a_secret_is_not_saved() {
        let (_dir, db) = library();
        let key = "export OPENAI_API_KEY=sk-proj-AbC123dEf456GhI789jKl012MnO345pQr";
        assert!(is_sensitive_clipboard(key), "fixture must trip the shared secret rules");
        assert_eq!(save_selection(&db, key), Ok(Outcome::Secret));
        assert!(db.get_prompts().unwrap().is_empty());
    }

    #[test]
    fn an_empty_selection_is_not_saved() {
        let (_dir, db) = library();
        assert_eq!(save_selection(&db, " \n\t "), Ok(Outcome::Empty));
        assert!(db.get_prompts().unwrap().is_empty());
    }

    #[test]
    fn every_outcome_says_what_happened() {
        assert_eq!(message(&Ok(Outcome::Saved("x".into()))), "Saved selection to PromptPro.");
        assert!(message(&Ok(Outcome::Secret)).starts_with("Selection not saved: it looks like it contains a secret"));
        assert_eq!(message(&Ok(Outcome::Empty)), "Selection not saved: it is empty.");
        assert_eq!(message(&Err("disk full".into())), "Selection not saved: disk full");
    }
}

//! Per-app rules: while a given app is frontmost, the Command Deck lists that rule's context
//! first, and the Deck, per-prompt hotkeys and tray items insert text with the rule's method.

use crate::deck::InjectMethod;
use promptpro_lib::db::{AppContext, Database};
use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use tauri::AppHandle;

/// The app that was frontmost when the Command Deck was last opened.
static DECK_TARGET: Mutex<Option<String>> = Mutex::new(None);

pub fn frontmost_app() -> Option<String> {
    active_win_pos_rs::get_active_window().ok().map(|w| w.app_name).filter(|n| !n.trim().is_empty())
}

/// Call before the Deck takes focus, so the rule follows the app the user was working in.
pub fn remember_deck_target() {
    let app = frontmost_app().filter(|a| !a.eq_ignore_ascii_case("PromptPro"));
    if let Ok(mut t) = DECK_TARGET.lock() {
        *t = app;
    }
}

/// The rule's method for `app`, or Paste when there is no app, no rule, or an unreadable rule.
pub fn method_for(db: &Database, app: Option<&str>) -> InjectMethod {
    app.and_then(|a| db.find_app_context(a).ok().flatten())
        .and_then(|r| InjectMethod::parse(&r.method))
        .unwrap_or(InjectMethod::Paste)
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DeckTarget {
    pub app: Option<String>,
    pub context_id: Option<String>,
    pub method: InjectMethod,
}

pub fn deck_target(db: &Database, app: Option<String>) -> DeckTarget {
    let rule = app.as_deref().and_then(|a| db.find_app_context(a).ok().flatten());
    DeckTarget {
        context_id: rule.as_ref().map(|r| r.context_id.clone()),
        method: rule.and_then(|r| InjectMethod::parse(&r.method)).unwrap_or(InjectMethod::Paste),
        app,
    }
}

fn open(app: &AppHandle) -> Result<Database, String> {
    Database::new(app).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_deck_target(app_handle: AppHandle) -> Result<DeckTarget, String> {
    let app = DECK_TARGET.lock().map_err(|e| e.to_string())?.clone();
    Ok(deck_target(&open(&app_handle)?, app))
}

#[tauri::command]
pub async fn get_app_contexts(app_handle: AppHandle) -> Result<Vec<AppContext>, String> {
    open(&app_handle)?.get_app_contexts().map_err(|e| e.to_string())
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AppContextInput {
    pub app: String,
    pub context_id: String,
    pub method: InjectMethod,
}

pub fn validate(db: &Database, input: AppContextInput) -> Result<AppContext, String> {
    let app = input.app.trim();
    if app.is_empty() {
        return Err("Enter the app's name as macOS shows it, e.g. \"Visual Studio Code\".".into());
    }
    let known = db.get_contexts().map_err(|e| e.to_string())?.iter().any(|c| c.id == input.context_id);
    if !known {
        return Err(format!("context {} does not exist", input.context_id));
    }
    Ok(AppContext { app: app.to_string(), context_id: input.context_id, method: input.method.as_str().into() })
}

#[tauri::command]
pub async fn set_app_context(app_handle: AppHandle, input: AppContextInput) -> Result<AppContext, String> {
    let db = open(&app_handle)?;
    let rule = validate(&db, input)?;
    db.set_app_context(&rule).map_err(|e| e.to_string())?;
    Ok(rule)
}

#[tauri::command]
pub async fn delete_app_context(app_handle: AppHandle, app: String) -> Result<(), String> {
    open(&app_handle)?.delete_app_context(&app).map(|_| ()).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn db() -> (tempfile::TempDir, Database) {
        let dir = tempfile::tempdir().unwrap();
        let db = Database::from_path(dir.path().join("t.db")).unwrap();
        (dir, db)
    }

    fn input(app: &str, ctx: &str, method: InjectMethod) -> AppContextInput {
        AppContextInput { app: app.into(), context_id: ctx.into(), method }
    }

    #[test]
    fn the_frontmost_apps_rule_sets_context_and_method() {
        let (_d, db) = db();
        let rule = validate(&db, input("Terminal", "default", InjectMethod::Type)).unwrap();
        db.set_app_context(&rule).unwrap();

        let t = deck_target(&db, Some("terminal".into()));
        assert_eq!(t.context_id.as_deref(), Some("default"));
        assert_eq!(t.method, InjectMethod::Type);
        assert_eq!(method_for(&db, Some("Terminal")), InjectMethod::Type);
    }

    #[test]
    fn no_app_or_no_rule_falls_back_to_paste_and_no_context() {
        let (_d, db) = db();
        assert_eq!(deck_target(&db, None), DeckTarget { app: None, context_id: None, method: InjectMethod::Paste });
        assert_eq!(deck_target(&db, Some("Safari".into())).context_id, None);
        assert_eq!(method_for(&db, Some("Safari")), InjectMethod::Paste);
    }

    #[test]
    fn a_corrupt_stored_method_falls_back_to_paste() {
        let (_d, db) = db();
        db.set_app_context(&AppContext { app: "Notes".into(), context_id: "default".into(), method: "fax".into() }).unwrap();
        assert_eq!(method_for(&db, Some("Notes")), InjectMethod::Paste);
    }

    #[test]
    fn rules_need_an_app_name_and_a_real_context() {
        let (_d, db) = db();
        assert!(validate(&db, input("  ", "default", InjectMethod::Paste)).is_err());
        assert!(validate(&db, input("Notes", "nope", InjectMethod::Paste)).unwrap_err().contains("does not exist"));
        let input_json = r#"{"app":"Notes","contextId":"default","method":"type","extra":1}"#;
        assert!(serde_json::from_str::<AppContextInput>(input_json).is_err(), "unknown fields are rejected");
    }
}

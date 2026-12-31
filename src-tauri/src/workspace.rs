//! Scratchpad and pins, stored in the database so they survive restarts.
//! A pin is a favorite prompt in the "Pinned" category: it shows up in the Command Deck and the
//! menu-bar favorites, and can be given a hotkey like any other prompt.

use promptpro_lib::db::Database;
use tauri::AppHandle;

pub const SCRATCHPAD_KEY: &str = "scratchpad";

/// Pinned texts, newest first.
pub fn pins(db: &Database) -> Result<Vec<String>, String> {
    db.get_pins().map_err(|e| e.to_string())
}

pub fn pin(db: &Database, text: &str) -> Result<bool, String> {
    db.pin(text).map_err(|e| e.to_string())
}

pub fn unpin(db: &Database, text: &str) -> Result<usize, String> {
    db.unpin(text).map_err(|e| e.to_string())
}

fn open(app: &AppHandle) -> Result<Database, String> {
    Database::new(app).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_scratchpad(app_handle: AppHandle) -> Result<String, String> {
    Ok(open(&app_handle)?.get_setting(SCRATCHPAD_KEY).map_err(|e| e.to_string())?.unwrap_or_default())
}

#[tauri::command]
pub async fn set_scratchpad(app_handle: AppHandle, text: String) -> Result<(), String> {
    open(&app_handle)?.set_setting(SCRATCHPAD_KEY, &text).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_pins(app_handle: AppHandle) -> Result<Vec<String>, String> {
    pins(&open(&app_handle)?)
}

#[tauri::command]
pub async fn pin_text(app_handle: AppHandle, text: String) -> Result<bool, String> {
    let added = pin(&open(&app_handle)?, &text)?;
    crate::tray::refresh(&app_handle);
    Ok(added)
}

#[tauri::command]
pub async fn unpin_text(app_handle: AppHandle, text: String) -> Result<usize, String> {
    let removed = unpin(&open(&app_handle)?, &text)?;
    crate::deck::prompts_deleted(&app_handle);
    Ok(removed)
}

#[cfg(test)]
mod tests {
    use super::*;
    use promptpro_lib::db::PIN_CATEGORY;

    fn db() -> (tempfile::TempDir, Database) {
        let dir = tempfile::tempdir().unwrap();
        let db = Database::from_path(dir.path().join("t.db")).unwrap();
        (dir, db)
    }

    #[test]
    fn pins_are_favorite_prompts_newest_first_without_duplicates() {
        let (_d, db) = db();
        assert!(pin(&db, "first").unwrap());
        std::thread::sleep(std::time::Duration::from_millis(5));
        assert!(pin(&db, "second").unwrap());
        assert!(!pin(&db, "first").unwrap(), "already pinned");
        assert!(!pin(&db, "   ").unwrap(), "blank");
        assert_eq!(pins(&db).unwrap(), vec!["second", "first"]);
        assert!(db.get_favorite_prompts().unwrap().iter().all(|p| p.category == PIN_CATEGORY));
    }

    #[test]
    fn unpin_removes_only_that_pin_and_leaves_other_prompts() {
        let (_d, db) = db();
        pin(&db, "keep").unwrap();
        pin(&db, "drop").unwrap();
        assert_eq!(unpin(&db, "drop").unwrap(), 1);
        assert!(db.list_deleted().unwrap().is_empty(), "an unpinned clip is not kept");
        assert_eq!(unpin(&db, "drop").unwrap(), 0);
        assert_eq!(pins(&db).unwrap(), vec!["keep"]);
    }

    #[test]
    fn scratchpad_round_trips_through_settings() {
        let (_d, db) = db();
        assert_eq!(db.get_setting(SCRATCHPAD_KEY).unwrap(), None);
        db.set_setting(SCRATCHPAD_KEY, "notes\nline 2").unwrap();
        let reopened = Database::from_path(_d.path().join("t.db")).unwrap();
        assert_eq!(reopened.get_setting(SCRATCHPAD_KEY).unwrap().as_deref(), Some("notes\nline 2"));
    }
}

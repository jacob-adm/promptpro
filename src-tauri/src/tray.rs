//! Menu-bar / system-tray menu. Rebuilt from the database whenever clips, favorites or the
//! capture switch change, so it always lists what is really stored.

use crate::{app_contexts, capture, deck};
use promptpro_lib::db::Database;
use std::thread;
use std::time::Duration;
use tauri::{
    AppHandle, CustomMenuItem, Manager, SystemTray, SystemTrayEvent, SystemTrayMenu, SystemTrayMenuItem,
    SystemTraySubmenu, WindowBuilder, WindowUrl,
};
use tracing::error;

const RECENT_CLIPS: usize = 8;
const FAVORITES: usize = 10;
const LABEL_CHARS: usize = 48;
/// Time for the menu to close and focus to settle on the app underneath before pasting.
const MENU_SETTLE: Duration = Duration::from_millis(150);

/// One-line menu label: first non-blank line, whitespace collapsed, truncated with an ellipsis.
pub fn menu_label(text: &str) -> String {
    let line = text.lines().find(|l| !l.trim().is_empty()).unwrap_or("").split_whitespace().collect::<Vec<_>>().join(" ");
    if line.chars().count() > LABEL_CHARS {
        format!("{}…", line.chars().take(LABEL_CHARS - 1).collect::<String>())
    } else if line.is_empty() {
        "(blank)".to_string()
    } else {
        line
    }
}

/// What the menu shows: (item id, label) for recent clips and favorite prompts, and the capture state.
pub struct TrayContent {
    pub clips: Vec<(String, String)>,
    pub favorites: Vec<(String, String)>,
    pub paused: bool,
}

fn load_content(app: &AppHandle) -> TrayContent {
    let Ok(db) = Database::new(app) else {
        return TrayContent { clips: vec![], favorites: vec![], paused: false };
    };
    let clips = db
        .list_inbox(false, RECENT_CLIPS as i64)
        .unwrap_or_default()
        .into_iter()
        .map(|c| (format!("clip:{}", c.id), menu_label(&c.text)))
        .collect();
    let favorites = db
        .get_favorite_prompts()
        .unwrap_or_default()
        .into_iter()
        .take(FAVORITES)
        .map(|p| (format!("fav:{}", p.id), menu_label(&p.text)))
        .collect();
    TrayContent { clips, favorites, paused: capture::load_settings(&db).paused }
}

fn submenu(title: &str, items: &[(String, String)], empty: &str) -> SystemTraySubmenu {
    let mut menu = SystemTrayMenu::new();
    if items.is_empty() {
        menu = menu.add_item(CustomMenuItem::new(format!("{title}:empty"), empty).disabled());
    }
    for (id, label) in items {
        menu = menu.add_item(CustomMenuItem::new(id.clone(), label.clone()));
    }
    SystemTraySubmenu::new(title, menu)
}

fn build_menu(content: &TrayContent) -> SystemTrayMenu {
    SystemTrayMenu::new()
        .add_item(CustomMenuItem::new("open", "Open PromptPro"))
        .add_item(CustomMenuItem::new("deck", "Command Deck…").accelerator(deck::DECK_SHORTCUT))
        .add_native_item(SystemTrayMenuItem::Separator)
        .add_submenu(submenu("Recent clips", &content.clips, "Nothing captured yet"))
        .add_submenu(submenu("Favorite prompts", &content.favorites, "No favorites yet"))
        .add_item(CustomMenuItem::new("copy_last", "Copy last used prompt"))
        .add_native_item(SystemTrayMenuItem::Separator)
        .add_item(CustomMenuItem::new(
            "toggle_capture",
            if content.paused { "Resume clipboard capture" } else { "Pause clipboard capture" },
        ))
        .add_native_item(SystemTrayMenuItem::Separator)
        .add_item(CustomMenuItem::new("quit", "Quit PromptPro"))
}

pub fn create_tray() -> SystemTray {
    SystemTray::new().with_menu(build_menu(&TrayContent { clips: vec![], favorites: vec![], paused: false }))
}

/// Rebuilds the menu from the database.
pub fn refresh(app: &AppHandle) {
    if let Err(e) = app.tray_handle().set_menu(build_menu(&load_content(app))) {
        error!("could not refresh tray menu: {e}");
    }
}

pub fn open_main(app: &AppHandle) {
    let window = match app.get_window("main") {
        Some(w) => Ok(w),
        None => WindowBuilder::new(app, "main", WindowUrl::App("index.html".into())).title("PromptPro").center().build(),
    };
    match window {
        Ok(w) => {
            let _ = w.show();
            let _ = w.set_focus();
        }
        Err(e) => error!("could not open main window: {e}"),
    }
}

/// Pastes off the UI thread so the menu can close and focus can return first.
fn paste_later(app: &AppHandle, job: impl FnOnce(&Database) -> Result<(), String> + Send + 'static) {
    let app = app.clone();
    thread::spawn(move || {
        thread::sleep(MENU_SETTLE);
        let outcome = Database::new(&app).map_err(|e| e.to_string()).and_then(|db| job(&db));
        if let Err(e) = outcome {
            error!("tray paste failed: {e}");
            let _ = app.emit_all("hotkey://failed", e);
        }
        refresh(&app);
    });
}

pub fn toggle_capture(app: &AppHandle) -> Result<(), String> {
    let db = Database::new(app).map_err(|e| e.to_string())?;
    let mut settings = capture::load_settings(&db);
    settings.paused = !settings.paused;
    let json = serde_json::to_string(&settings).map_err(|e| e.to_string())?;
    db.set_setting(capture::SETTINGS_KEY, &json).map_err(|e| e.to_string())?;
    let _ = app.emit_all("inbox://changed", ());
    Ok(())
}

pub fn handle_tray_event(app: &AppHandle, event: SystemTrayEvent) {
    match event {
        SystemTrayEvent::MenuItemClick { id, .. } => match id.as_str() {
            "open" => open_main(app),
            "deck" => {
                if let Err(e) = deck::show_deck(app) {
                    error!("could not open the Command Deck: {e}");
                }
            }
            "copy_last" => {
                let app_handle = app.clone();
                tauri::async_runtime::spawn(async move {
                    if let Ok(Some(prompt)) = super::get_last_used_prompt(app_handle.clone()).await {
                        if let Err(e) = super::copy_to_clipboard(prompt.text, app_handle).await {
                            error!("Failed to copy to clipboard: {}", e);
                        }
                    }
                });
            }
            "toggle_capture" => {
                if let Err(e) = toggle_capture(app) {
                    error!("could not change capture setting: {e}");
                }
                refresh(app);
            }
            "quit" => std::process::exit(0),
            other => {
                if let Some(clip_id) = other.strip_prefix("clip:") {
                    let clip_id = clip_id.to_string();
                    let handle = app.clone();
                    paste_later(app, move |db| {
                        let item = db.get_inbox_item(&clip_id).map_err(|e| e.to_string())?.ok_or("clip no longer exists")?;
                        deck::deliver_clip(&handle, &item, app_contexts::method_for(db, app_contexts::frontmost_app().as_deref()))
                    });
                } else if let Some(prompt_id) = other.strip_prefix("fav:") {
                    let prompt_id = prompt_id.to_string();
                    let handle = app.clone();
                    paste_later(app, move |db| {
                        let method = app_contexts::method_for(db, app_contexts::frontmost_app().as_deref());
                        deck::use_in_background(&handle, db, &prompt_id, method, "tray", || {})
                    });
                }
            }
        },
        SystemTrayEvent::LeftClick { .. } if !cfg!(target_os = "macos") => open_main(app),
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn labels_use_the_first_real_line_collapsed_and_truncated() {
        assert_eq!(menu_label("\n\n  Review   this\tcode \nsecond line"), "Review this code");
        assert_eq!(menu_label("   \n "), "(blank)");
        let long = "x".repeat(100);
        let label = menu_label(&long);
        assert_eq!(label.chars().count(), LABEL_CHARS);
        assert!(label.ends_with('…'));
        assert_eq!(menu_label("héllo wörld"), "héllo wörld", "multibyte text is not split mid-character");
    }
}

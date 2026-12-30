//! Dock menu (macOS): right-click PromptPro in the Dock for New prompt, Command Deck and the
//! capture switch. Tauri 1 has no Dock menu API, so `install` adds `applicationDockMenu:` to the
//! app delegate through the Objective-C runtime. The menu is rebuilt each time it opens, so the
//! capture label is always current.

use crate::{capture, deck, tray};
use promptpro_lib::db::Database;
use tauri::{AppHandle, Manager};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DockAction {
    NewPrompt,
    CommandDeck,
    ToggleCapture,
}

impl DockAction {
    const ALL: [DockAction; 3] = [DockAction::NewPrompt, DockAction::CommandDeck, DockAction::ToggleCapture];

    pub fn tag(self) -> i64 {
        Self::ALL.iter().position(|a| *a == self).unwrap() as i64 + 1
    }

    pub fn from_tag(tag: i64) -> Option<Self> {
        usize::try_from(tag - 1).ok().and_then(|i| Self::ALL.get(i).copied())
    }
}

/// The menu's items, in order, with labels for the current capture state.
pub fn items(paused: bool) -> Vec<(DockAction, &'static str)> {
    vec![
        (DockAction::NewPrompt, "New Prompt"),
        (DockAction::CommandDeck, "Command Deck"),
        (DockAction::ToggleCapture, if paused { "Resume Clipboard Capture" } else { "Pause Clipboard Capture" }),
    ]
}

/// Set by New Prompt until the main window takes it. The event alone is lost when the window
/// is still loading (a cold start, or after it was closed), so the page also asks on load.
static NEW_PROMPT_PENDING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// True once per New Prompt request.
#[tauri::command]
pub async fn take_new_prompt_request() -> bool {
    take_new_prompt()
}

fn take_new_prompt() -> bool {
    NEW_PROMPT_PENDING.swap(false, std::sync::atomic::Ordering::SeqCst)
}

pub fn run(app: &AppHandle, action: DockAction) {
    match action {
        DockAction::NewPrompt => {
            NEW_PROMPT_PENDING.store(true, std::sync::atomic::Ordering::SeqCst);
            tray::open_main(app);
            let _ = app.emit_all("app://new-prompt", ());
        }
        DockAction::CommandDeck => {
            if let Err(e) = deck::show_deck(app) {
                eprintln!("[dock] could not open the Command Deck: {e}");
            }
        }
        DockAction::ToggleCapture => {
            if let Err(e) = tray::toggle_capture(app) {
                eprintln!("[dock] could not change capture setting: {e}");
            }
            tray::refresh(app);
        }
    }
}

fn paused(app: &AppHandle) -> bool {
    Database::new(app).map(|db| capture::load_settings(&db).paused).unwrap_or(false)
}

#[cfg(target_os = "macos")]
pub fn install(app: &AppHandle) -> Result<(), String> {
    macos::install(app.clone())
}

#[cfg(not(target_os = "macos"))]
pub fn install(_app: &AppHandle) -> Result<(), String> {
    Ok(())
}

#[cfg(target_os = "macos")]
#[allow(unexpected_cfgs)] // objc 0.2 macros test a `cargo-clippy` cfg that newer rustc flags
mod macos {
    use super::*;
    use cocoa::base::{id, nil};
    use cocoa::foundation::NSString;
    use objc::declare::ClassDecl;
    use objc::runtime::{class_addMethod, Class, Object, Sel, BOOL, NO, YES};
    use objc::{class, msg_send, sel, sel_impl};
    use std::sync::OnceLock;

    static APP: OnceLock<AppHandle> = OnceLock::new();
    /// The object every Dock item sends its action to; created once, never released.
    static TARGET: OnceLock<usize> = OnceLock::new();

    extern "C" fn dock_item(_this: &Object, _cmd: Sel, sender: id) {
        let tag: i64 = unsafe { msg_send![sender, tag] };
        if let (Some(app), Some(action)) = (APP.get(), DockAction::from_tag(tag)) {
            run(app, action);
        }
    }

    extern "C" fn application_dock_menu(_this: &Object, _cmd: Sel, _sender: id) -> id {
        let (Some(app), Some(&target)) = (APP.get(), TARGET.get()) else { return nil };
        unsafe {
            let menu: id = msg_send![class!(NSMenu), new];
            let _: () = msg_send![menu, setAutoenablesItems: NO];
            for (action, label) in items(paused(app)) {
                let title = NSString::alloc(nil).init_str(label);
                let empty = NSString::alloc(nil).init_str("");
                let item: id = msg_send![class!(NSMenuItem), alloc];
                let item: id = msg_send![item, initWithTitle: title action: sel!(dockItem:) keyEquivalent: empty];
                let _: () = msg_send![item, setTarget: target as id];
                let _: () = msg_send![item, setTag: action.tag()];
                let _: () = msg_send![menu, addItem: item];
                let _: () = msg_send![item, release];
                let _: () = msg_send![title, release];
                let _: () = msg_send![empty, release];
            }
            msg_send![menu, autorelease]
        }
    }

    /// A click on the Dock icon. AppKit brings back a minimised window, but not one that was closed or never shown.
    extern "C" fn application_should_handle_reopen(_this: &Object, _cmd: Sel, _sender: id, _visible: BOOL) -> BOOL {
        match APP.get() {
            Some(app) if !app.get_window("main").is_some_and(|w| w.is_visible().unwrap_or(false) || w.is_minimized().unwrap_or(false)) => {
                tray::open_main(app);
                NO
            }
            _ => YES,
        }
    }

    pub fn install(app: AppHandle) -> Result<(), String> {
        APP.set(app).map_err(|_| "Dock menu already installed".to_string())?;
        unsafe {
            let mut decl = ClassDecl::new("PromptProDockTarget", class!(NSObject)).ok_or("Dock target class exists")?;
            decl.add_method(sel!(dockItem:), dock_item as extern "C" fn(&Object, Sel, id));
            let target: id = msg_send![decl.register(), new];
            let _ = TARGET.set(target as usize);

            let ns_app: id = msg_send![class!(NSApplication), sharedApplication];
            let delegate: id = msg_send![ns_app, delegate];
            if delegate == nil {
                return Err("no app delegate".into());
            }
            let delegate_class: *mut Class = msg_send![delegate, class];
            let imp: extern "C" fn(&Object, Sel, id) -> id = application_dock_menu;
            let added: BOOL = class_addMethod(
                delegate_class,
                sel!(applicationDockMenu:),
                std::mem::transmute::<extern "C" fn(&Object, Sel, id) -> id, objc::runtime::Imp>(imp),
                c"@@:@".as_ptr(),
            );
            if added == NO {
                return Err("app delegate already has a Dock menu".into());
            }
            let imp: extern "C" fn(&Object, Sel, id, BOOL) -> BOOL = application_should_handle_reopen;
            let types = format!("{0}@:@{0}\0", if cfg!(target_arch = "aarch64") { "B" } else { "c" }); // BOOL's code
            let added: BOOL = class_addMethod(
                delegate_class,
                sel!(applicationShouldHandleReopen:hasVisibleWindows:),
                std::mem::transmute::<extern "C" fn(&Object, Sel, id, BOOL) -> BOOL, objc::runtime::Imp>(imp),
                types.as_ptr().cast(),
            );
            if added == NO {
                return Err("app delegate already handles a click on the Dock icon".into());
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tags_round_trip_and_reject_unknown_values() {
        for (action, _) in items(false) {
            assert_eq!(DockAction::from_tag(action.tag()), Some(action));
        }
        assert_eq!(DockAction::from_tag(0), None, "AppKit's default tag must not trigger anything");
        assert_eq!(DockAction::from_tag(4), None);
        assert_eq!(DockAction::from_tag(-1), None);
    }

    #[test]
    fn a_new_prompt_request_is_taken_exactly_once() {
        NEW_PROMPT_PENDING.store(true, std::sync::atomic::Ordering::SeqCst);
        assert!(take_new_prompt());
        assert!(!take_new_prompt(), "the event and the page load cannot both open one");
    }

    #[test]
    fn capture_item_label_follows_the_switch() {
        assert_eq!(items(false)[2], (DockAction::ToggleCapture, "Pause Clipboard Capture"));
        assert_eq!(items(true)[2], (DockAction::ToggleCapture, "Resume Clipboard Capture"));
        assert_eq!(items(false).iter().map(|(a, _)| *a).collect::<Vec<_>>(), DockAction::ALL);
    }
}
